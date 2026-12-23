import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { SHIPMENT_STATUSES } from "@/lib/constants";
import { handleOrderDispatched } from "@/lib/distribution";
import { parseJsonBody } from "@/lib/http";
import { emitRealtimeEvent } from "@/lib/events";
import { type DbClient, generateId, pool, query, queryOne, withTransaction } from "@/lib/db";
import {
  isValidIndianPincodeFormat,
  validatePincodeWithShiprocket,
} from "@/lib/shiprocket";

const ALLOWED_COURIER_PARTNERS = new Set([
  "Shiprocket",
  "DTDC",
  "Speedpost",
  "Delhivery",
]);

const orderActionSchema = z.object({
  action: z.enum([
    "CONFIRM",
    "DISPATCH",
    "UPDATE_DISPATCH",
    "CANCEL",
    "UPDATE_SHIPMENT",
    "UPDATE_ADDRESS",
  ]),
  shipmentStatus: z.enum(SHIPMENT_STATUSES).optional(),
  courierName: z.string().trim().max(120).optional(),
  trackingNumber: z.string().trim().max(120).optional(),
  managerNotes: z.string().trim().max(1000).optional(),
  shippingAddress: z.string().trim().min(2).max(500).optional(),
  shippingArea: z.string().trim().max(120).optional(),
  shippingCity: z.string().trim().max(120).optional(),
  shippingState: z.string().trim().max(120).optional(),
  shippingPincode: z.string().trim().max(12).optional(),
});

async function fetchOrderWithRelations(db: DbClient, orderId: string) {
  const res = await db.query(
    `SELECT o.*,
            row_to_json(l.*) AS "lead",
            json_build_object('id', a."id", 'name', a."name") AS "agent",
            CASE WHEN m."id" IS NOT NULL THEN json_build_object('id', m."id", 'name', m."name") ELSE NULL END AS "manager",
            COALESCE(
              (SELECT json_agg(oi.*) FROM "OrderItem" oi WHERE oi."orderId" = o."id"),
              '[]'::json
            ) AS "items",
            COALESCE(
              (SELECT json_agg(ol.* ORDER BY ol."createdAt" DESC) FROM "OrderLog" ol WHERE ol."orderId" = o."id"),
              '[]'::json
            ) AS "logs"
     FROM "Order" o
     LEFT JOIN "Lead" l ON l."id" = o."leadId"
     LEFT JOIN "User" a ON a."id" = o."agentId"
     LEFT JOIN "User" m ON m."id" = o."managerId"
     WHERE o."id" = $1`,
    [orderId]
  );
  return res.rows[0] ?? null;
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession([
    "ADMIN",
    "CONFIRMATION_EXECUTIVE",
    "DISPATCH_EXECUTIVE",
    "LOGISTICS_EXECUTIVE",
  ]);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const existing = await queryOne<{
    id: string;
    status: string;
    shipmentStatus: string | null;
    courierName: string | null;
    trackingNumber: string | null;
    confirmedAt: Date | null;
    managerNotes: string | null;
  }>(
    `SELECT "id", "status", "shipmentStatus", "courierName", "trackingNumber", "confirmedAt", "managerNotes" FROM "Order" WHERE "id" = $1`,
    [id]
  );
  if (!existing) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = orderActionSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid order action" }, { status: 400 });
  }

  const {
    action,
    shipmentStatus,
    courierName,
    trackingNumber,
    managerNotes,
    shippingAddress,
    shippingArea,
    shippingCity,
    shippingState,
    shippingPincode,
  } = parsed.data;

  const role = auth.user.role;
  const actionAllowed =
    role === "ADMIN" ||
    (role === "CONFIRMATION_EXECUTIVE" &&
      (action === "CONFIRM" ||
        action === "CANCEL" ||
        action === "UPDATE_ADDRESS")) ||
    (role === "DISPATCH_EXECUTIVE" &&
      (action === "DISPATCH" || action === "UPDATE_DISPATCH")) ||
    (role === "LOGISTICS_EXECUTIVE" && action === "UPDATE_SHIPMENT");

  if (!actionAllowed) {
    return NextResponse.json(
      { error: "You do not have permission to perform this order action." },
      { status: 403 }
    );
  }

  const now = new Date();

  if (action === "CONFIRM") {
    if (existing.status === "DISPATCHED" || existing.status === "CANCELLED") {
      return NextResponse.json(
        { error: `Cannot confirm an order in ${existing.status} state.` },
        { status: 400 }
      );
    }
    await query(
      `UPDATE "Order"
       SET "status" = 'CONFIRMED', "managerId" = $1, "confirmedAt" = $2, "managerNotes" = $3, "updatedAt" = $2
       WHERE "id" = $4`,
      [auth.user.userId, now, managerNotes?.trim() || existing.managerNotes, id]
    );
    await query(
      `INSERT INTO "OrderLog" ("id", "orderId", "actorId", "actorName", "action", "details", "createdAt")
       VALUES ($1, $2, $3, $4, 'CONFIRMED', $5, $6)`,
      [generateId(), id, auth.user.userId, auth.user.name, managerNotes?.trim() || null, now]
    );
    const order = await fetchOrderWithRelations(pool, id);
    if (role === "CONFIRMATION_EXECUTIVE" && order) {
      delete order.trackingNumber;
      delete order.courierName;
      delete order.logs;
    }
    emitRealtimeEvent("orders", "confirmed");
    return NextResponse.json({ order });
  }

  if (action === "UPDATE_ADDRESS") {
    if (existing.status === "DISPATCHED" || existing.status === "CANCELLED") {
      return NextResponse.json(
        {
          error: `Cannot edit shipping address for an order in ${existing.status} state.`,
        },
        { status: 400 }
      );
    }
    const cleanAddress = shippingAddress?.trim() || "";
    if (cleanAddress.length < 2) {
      return NextResponse.json(
        { error: "Shipping address is required (at least 2 characters)." },
        { status: 400 }
      );
    }
    const rawPin =
      shippingPincode?.trim() ||
      cleanAddress.match(/\b[1-9][0-9]{5}\b/)?.[0] ||
      "";
    let validatedPincode: string | null = null;
    if (rawPin) {
      if (!isValidIndianPincodeFormat(rawPin)) {
        return NextResponse.json(
          { error: "Delivery pincode must be a valid 6-digit Indian pincode." },
          { status: 400 }
        );
      }
      const check = await validatePincodeWithShiprocket(rawPin);
      if (check.configured && !check.valid) {
        return NextResponse.json(
          { error: check.message || "Invalid delivery pincode in Shiprocket." },
          { status: 400 }
        );
      }
      validatedPincode = rawPin;
    }

    await query(
      `UPDATE "Order"
       SET "shippingAddress" = $1,
           "shippingArea" = $2,
           "shippingCity" = $3,
           "shippingState" = $4,
           "shippingPincode" = $5,
           "updatedAt" = $6
       WHERE "id" = $7`,
      [
        cleanAddress,
        shippingArea?.trim() || null,
        shippingCity?.trim() || null,
        shippingState?.trim() || null,
        validatedPincode,
        now,
        id,
      ]
    );
    await query(
      `INSERT INTO "OrderLog" ("id", "orderId", "actorId", "actorName", "action", "details", "createdAt")
       VALUES ($1, $2, $3, $4, 'ADDRESS_UPDATED', $5, $6)`,
      [
        generateId(),
        id,
        auth.user.userId,
        auth.user.name,
        [cleanAddress, shippingCity?.trim(), validatedPincode].filter(Boolean).join(", "),
        now,
      ]
    );
    const order = await fetchOrderWithRelations(pool, id);
    if (role === "CONFIRMATION_EXECUTIVE" && order) {
      delete order.trackingNumber;
      delete order.courierName;
      delete order.logs;
    }
    emitRealtimeEvent("orders", "address_updated");
    return NextResponse.json({ order });
  }

  if (action === "DISPATCH") {
    if (existing.status === "CANCELLED" || existing.status === "DISPATCHED") {
      return NextResponse.json(
        {
          error:
            existing.status === "DISPATCHED"
              ? "Order has already been dispatched."
              : "Cannot dispatch a cancelled order.",
        },
        { status: 400 }
      );
    }
    if (existing.status !== "CONFIRMED") {
      return NextResponse.json(
        { error: "An order must be confirmed before it can be dispatched." },
        { status: 400 }
      );
    }
    if (!courierName?.trim()) {
      return NextResponse.json(
        { error: "Courier name is required to dispatch." },
        { status: 400 }
      );
    }
    if (!ALLOWED_COURIER_PARTNERS.has(courierName.trim())) {
      return NextResponse.json(
        {
          error:
            "Courier partner must be one of: Shiprocket, DTDC, Speedpost, or Delhivery.",
        },
        { status: 400 }
      );
    }

    const { order, assignedUnassignedCount } = await withTransaction(
      async (tx) => {
        await tx.query(
          `UPDATE "Order"
           SET "status" = 'DISPATCHED',
               "managerId" = $1,
               "confirmedAt" = $2,
               "dispatchedAt" = $3,
               "courierName" = $4,
               "trackingNumber" = $5,
               "shipmentStatus" = 'IN_TRANSIT',
               "managerNotes" = $6,
               "updatedAt" = $3
           WHERE "id" = $7`,
          [
            auth.user.userId,
            existing.confirmedAt ?? now,
            now,
            courierName.trim(),
            trackingNumber?.trim() || null,
            managerNotes?.trim() || existing.managerNotes,
            id,
          ]
        );
        await tx.query(
          `INSERT INTO "OrderLog" ("id", "orderId", "actorId", "actorName", "action", "details", "createdAt")
           VALUES ($1, $2, $3, $4, 'DISPATCHED', $5, $6)`,
          [
            generateId(),
            id,
            auth.user.userId,
            auth.user.name,
            [courierName.trim(), trackingNumber?.trim() ? `AWB: ${trackingNumber.trim()}` : null]
              .filter(Boolean)
              .join(" • "),
            now,
          ]
        );
        const updated = await fetchOrderWithRelations(tx, id);
        const { assignedCount } = await handleOrderDispatched(tx);
        return { order: updated, assignedUnassignedCount: assignedCount };
      }
    );
    emitRealtimeEvent("orders", "dispatched");
    if (assignedUnassignedCount > 0) {
      emitRealtimeEvent("leads", "distributed");
    }
    return NextResponse.json({ order, assignedUnassignedCount });
  }

  if (action === "UPDATE_DISPATCH") {
    if (
      existing.status !== "DISPATCHED" ||
      existing.shipmentStatus !== "IN_TRANSIT"
    ) {
      return NextResponse.json(
        {
          error:
            "Dispatch details can only be edited while the order is In Transit.",
        },
        { status: 400 }
      );
    }
    if (!courierName?.trim()) {
      return NextResponse.json(
        { error: "Courier name is required." },
        { status: 400 }
      );
    }
    if (!ALLOWED_COURIER_PARTNERS.has(courierName.trim())) {
      return NextResponse.json(
        {
          error:
            "Courier partner must be one of: Shiprocket, DTDC, Speedpost, or Delhivery.",
        },
        { status: 400 }
      );
    }

    await query(
      `UPDATE "Order"
       SET "courierName" = $1,
           "trackingNumber" = $2,
           "managerNotes" = $3,
           "updatedAt" = $4
       WHERE "id" = $5`,
      [
        courierName.trim(),
        trackingNumber?.trim() || null,
        managerNotes !== undefined
          ? managerNotes.trim() || null
          : existing.managerNotes,
        now,
        id,
      ]
    );
    await query(
      `INSERT INTO "OrderLog" ("id", "orderId", "actorId", "actorName", "action", "details", "createdAt")
       VALUES ($1, $2, $3, $4, 'DISPATCH_UPDATED', $5, $6)`,
      [
        generateId(),
        id,
        auth.user.userId,
        auth.user.name,
        [courierName.trim(), trackingNumber?.trim() ? `AWB: ${trackingNumber.trim()}` : null]
          .filter(Boolean)
          .join(" • "),
        now,
      ]
    );
    const order = await fetchOrderWithRelations(pool, id);
    emitRealtimeEvent("orders", "dispatch_updated");
    return NextResponse.json({ order });
  }

  if (action === "UPDATE_SHIPMENT") {
    if (existing.status !== "DISPATCHED") {
      return NextResponse.json(
        { error: "Shipment tracking can only be updated for dispatched orders." },
        { status: 400 }
      );
    }
    if (!shipmentStatus) {
      return NextResponse.json(
        { error: "Shipment status (IN_TRANSIT, DELIVERED, or RTO) is required." },
        { status: 400 }
      );
    }
    if (courierName?.trim() && !ALLOWED_COURIER_PARTNERS.has(courierName.trim())) {
      return NextResponse.json(
        {
          error:
            "Courier partner must be one of: Shiprocket, DTDC, Speedpost, or Delhivery.",
        },
        { status: 400 }
      );
    }

    await query(
      `UPDATE "Order"
       SET "shipmentStatus" = $1,
           "deliveredAt" = CASE WHEN $1 = 'DELIVERED' THEN COALESCE("deliveredAt", $2) ELSE NULL END,
           "rtoAt" = CASE WHEN $1 = 'RTO' THEN COALESCE("rtoAt", $2) ELSE NULL END,
           "courierName" = $3,
           "trackingNumber" = $4,
           "managerNotes" = $5,
           "updatedAt" = $2
       WHERE "id" = $6`,
      [
        shipmentStatus,
        now,
        courierName?.trim() || existing.courierName,
        trackingNumber?.trim() || existing.trackingNumber,
        managerNotes?.trim() || existing.managerNotes,
        id,
      ]
    );
    await query(
      `INSERT INTO "OrderLog" ("id", "orderId", "actorId", "actorName", "action", "details", "createdAt")
       VALUES ($1, $2, $3, $4, 'SHIPMENT_UPDATED', $5, $6)`,
      [generateId(), id, auth.user.userId, auth.user.name, shipmentStatus, now]
    );
    const order = await fetchOrderWithRelations(pool, id);
    emitRealtimeEvent("orders", "shipment_updated");
    return NextResponse.json({ order });
  }

  // CANCEL
  if (existing.status === "DISPATCHED") {
    return NextResponse.json(
      { error: "Cannot cancel an order that has already been dispatched." },
      { status: 400 }
    );
  }
  if (existing.status === "CANCELLED") {
    return NextResponse.json(
      { error: "Order is already cancelled." },
      { status: 400 }
    );
  }

  const { order, assignedUnassignedCount } = await withTransaction(async (tx) => {
    await tx.query(
      `UPDATE "Order"
       SET "status" = 'CANCELLED', "managerId" = $1, "managerNotes" = $2, "updatedAt" = NOW()
       WHERE "id" = $3`,
      [auth.user.userId, managerNotes?.trim() || existing.managerNotes, id]
    );
    await tx.query(
      `INSERT INTO "OrderLog" ("id", "orderId", "actorId", "actorName", "action", "details", "createdAt")
       VALUES ($1, $2, $3, $4, 'CANCELLED', $5, NOW())`,
      [generateId(), id, auth.user.userId, auth.user.name, managerNotes?.trim() || null]
    );
    const updated = await fetchOrderWithRelations(tx, id);
    const { assignedCount } = await handleOrderDispatched(tx);
    return { order: updated, assignedUnassignedCount: assignedCount };
  });
  if (role === "CONFIRMATION_EXECUTIVE" && order) {
    delete order.trackingNumber;
    delete order.courierName;
  }
  emitRealtimeEvent("orders", "cancelled");
  if (assignedUnassignedCount > 0) {
    emitRealtimeEvent("leads", "distributed");
  }
  return NextResponse.json({ order, assignedUnassignedCount });
}
