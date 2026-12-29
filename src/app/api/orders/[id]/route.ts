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
    "HOLD",
    "UPDATE_SHIPMENT",
    "UPDATE_ADDRESS",
    "UPDATE_ORDER_DETAILS",
    "UPDATE_CONFIRMATION_REMARKS",
  ]),
  shipmentStatus: z.enum(SHIPMENT_STATUSES).optional(),
  courierName: z.string().trim().max(120).optional(),
  trackingNumber: z.string().trim().max(120).optional(),
  managerNotes: z.string().trim().max(1000).optional(),
  confirmationRemarks: z.string().trim().max(1000).optional(),
  leadName: z.string().trim().min(1).max(120).optional(),
  leadPhone: z.string().trim().min(3).max(32).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().optional(),
        productName: z.string().trim().min(1).max(200),
        quantity: z.number().int().min(1).max(500),
        unitPrice: z.number().min(0).max(1_000_000),
      })
    )
    .optional(),
  totalAmount: z.number().positive().max(10_000_000).optional(),
  paymentMethod: z.enum(["COD", "PREPAID"]).optional(),
  tokenAmount: z.number().min(0).max(10_000_000).optional(),
  orderSource: z.string().trim().max(80).optional(),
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

  await query(
    `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "confirmationRemarks" TEXT`
  );
  await query(
    `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "orderSource" TEXT`
  );

  const { id } = await context.params;
  const existing = await queryOne<{
    id: string;
    leadId: string;
    status: string;
    shipmentStatus: string | null;
    courierName: string | null;
    trackingNumber: string | null;
    confirmedAt: Date | null;
    managerNotes: string | null;
    confirmationRemarks: string | null;
  }>(
    `SELECT "id", "leadId", "status", "shipmentStatus", "courierName", "trackingNumber", "confirmedAt", "managerNotes", "confirmationRemarks" FROM "Order" WHERE "id" = $1`,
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
    confirmationRemarks,
    leadName,
    leadPhone,
    items,
    paymentMethod,
    tokenAmount,
    orderSource,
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
        action === "HOLD" ||
        action === "UPDATE_ADDRESS" ||
        action === "UPDATE_ORDER_DETAILS" ||
        action === "UPDATE_CONFIRMATION_REMARKS")) ||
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

  if (action === "HOLD") {
    if (
      existing.status === "DISPATCHED" ||
      existing.status === "CANCELLED" ||
      existing.status === "ON_HOLD"
    ) {
      return NextResponse.json(
        { error: `Cannot put an order in ${existing.status} state on hold.` },
        { status: 400 }
      );
    }
    const nextRemarks =
      confirmationRemarks !== undefined
        ? confirmationRemarks.trim() || null
        : existing.confirmationRemarks;
    await query(
      `UPDATE "Order"
       SET "status" = 'ON_HOLD', "managerId" = $1, "confirmationRemarks" = $2, "updatedAt" = $3
       WHERE "id" = $4`,
      [auth.user.userId, nextRemarks, now, id]
    );
    await query(
      `INSERT INTO "OrderLog" ("id", "orderId", "actorId", "actorName", "action", "details", "createdAt")
       VALUES ($1, $2, $3, $4, 'ON_HOLD', $5, $6)`,
      [
        generateId(),
        id,
        auth.user.userId,
        auth.user.name,
        confirmationRemarks?.trim() || null,
        now,
      ]
    );
    const order = await fetchOrderWithRelations(pool, id);
    if (role === "CONFIRMATION_EXECUTIVE" && order) {
      delete order.trackingNumber;
      delete order.courierName;
      delete order.logs;
    }
    emitRealtimeEvent("orders", "updated");
    return NextResponse.json({ order });
  }

  if (action === "UPDATE_ORDER_DETAILS") {
    if (existing.status === "DISPATCHED" || existing.status === "CANCELLED") {
      return NextResponse.json(
        { error: `Cannot edit order details in ${existing.status} state.` },
        { status: 400 }
      );
    }
    if (!items || items.length === 0) {
      return NextResponse.json(
        { error: "At least one product item is required." },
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

    const normalizedItems = items.map((item) => ({
      productId: item.productId || null,
      productName: item.productName.trim(),
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice.toFixed(2)),
      lineTotal: Number((item.quantity * item.unitPrice).toFixed(2)),
    }));
    const totalQuantity = normalizedItems.reduce((sum, i) => sum + i.quantity, 0);
    const finalAmount = Number(
      normalizedItems.reduce((sum, i) => sum + i.lineTotal, 0).toFixed(2)
    );
    if (finalAmount <= 0) {
      return NextResponse.json(
        { error: "Order total amount must be greater than 0." },
        { status: 400 }
      );
    }
    const nextPaymentMethod = paymentMethod === "PREPAID" ? "PREPAID" : "COD";
    const nextTokenAmount =
      nextPaymentMethod === "PREPAID"
        ? 0
        : Number((tokenAmount ?? 0).toFixed(2));
    if (nextTokenAmount > finalAmount) {
      return NextResponse.json(
        { error: "Token money cannot exceed the final order amount." },
        { status: 400 }
      );
    }
    const summaryProductName = normalizedItems
      .map((i) =>
        i.quantity > 1 ? `${i.productName} (×${i.quantity})` : i.productName
      )
      .join(" + ");

    const order = await withTransaction(async (tx) => {
      if (leadName || leadPhone) {
        const leadSets: string[] = [`"updatedAt" = $1`];
        const leadParams: unknown[] = [now];
        if (leadName) {
          leadParams.push(leadName.trim());
          leadSets.push(`"name" = $${leadParams.length}`);
        }
        if (leadPhone) {
          leadParams.push(leadPhone.trim());
          leadSets.push(`"phone" = $${leadParams.length}`);
        }
        if (shippingCity) {
          leadParams.push(shippingCity.trim());
          leadSets.push(`"city" = $${leadParams.length}`);
        }
        leadParams.push(existing.leadId);
        await tx.query(
          `UPDATE "Lead" SET ${leadSets.join(", ")} WHERE "id" = $${leadParams.length}`,
          leadParams
        );
      }

      await tx.query(
        `UPDATE "Order"
         SET "productName" = $1,
             "quantity" = $2,
             "totalAmount" = $3,
             "shippingAddress" = $4,
             "shippingArea" = $5,
             "shippingCity" = $6,
             "shippingState" = $7,
             "shippingPincode" = $8,
             "paymentMethod" = $9,
             "tokenAmount" = $10,
             "orderSource" = COALESCE($11, "orderSource"),
             "updatedAt" = $12
         WHERE "id" = $13`,
        [
          summaryProductName,
          totalQuantity,
          finalAmount,
          cleanAddress,
          shippingArea?.trim() || null,
          shippingCity?.trim() || null,
          shippingState?.trim() || null,
          validatedPincode,
          nextPaymentMethod,
          nextTokenAmount,
          orderSource?.trim() || null,
          now,
          id,
        ]
      );

      await tx.query(`DELETE FROM "OrderItem" WHERE "orderId" = $1`, [id]);
      for (const item of normalizedItems) {
        await tx.query(
          `INSERT INTO "OrderItem" ("id", "orderId", "productId", "productName", "quantity", "unitPrice", "lineTotal")
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            generateId(),
            id,
            item.productId,
            item.productName,
            item.quantity,
            item.unitPrice,
            item.lineTotal,
          ]
        );
      }

      await tx.query(
        `INSERT INTO "OrderLog" ("id", "orderId", "actorId", "actorName", "action", "details", "createdAt")
         VALUES ($1, $2, $3, $4, 'ORDER_EDITED', $5, $6)`,
        [
          generateId(),
          id,
          auth.user.userId,
          auth.user.name,
          `${summaryProductName} • ₹${finalAmount}`,
          now,
        ]
      );

      return fetchOrderWithRelations(tx, id);
    });

    if (role === "CONFIRMATION_EXECUTIVE" && order) {
      delete order.trackingNumber;
      delete order.courierName;
      delete order.logs;
    }
    emitRealtimeEvent("orders", "updated");
    emitRealtimeEvent("leads", "updated");
    return NextResponse.json({ order });
  }

  if (action === "UPDATE_CONFIRMATION_REMARKS") {
    const nextRemarks = confirmationRemarks?.trim() || null;
    await query(
      `UPDATE "Order"
       SET "confirmationRemarks" = $1, "updatedAt" = $2
       WHERE "id" = $3`,
      [nextRemarks, now, id]
    );
    await query(
      `INSERT INTO "OrderLog" ("id", "orderId", "actorId", "actorName", "action", "details", "createdAt")
       VALUES ($1, $2, $3, $4, 'CONFIRMATION_REMARKS', $5, $6)`,
      [generateId(), id, auth.user.userId, auth.user.name, nextRemarks, now]
    );
    const order = await fetchOrderWithRelations(pool, id);
    if (role === "CONFIRMATION_EXECUTIVE" && order) {
      delete order.trackingNumber;
      delete order.courierName;
      delete order.logs;
    }
    emitRealtimeEvent("orders", "updated");
    return NextResponse.json({ order });
  }

  if (action === "CONFIRM") {
    if (existing.status === "DISPATCHED" || existing.status === "CANCELLED") {
      return NextResponse.json(
        { error: `Cannot confirm an order in ${existing.status} state.` },
        { status: 400 }
      );
    }
    const nextRemarks =
      confirmationRemarks !== undefined
        ? confirmationRemarks.trim() || null
        : existing.confirmationRemarks;
    await query(
      `UPDATE "Order"
       SET "status" = 'CONFIRMED', "managerId" = $1, "confirmedAt" = $2, "managerNotes" = $3, "confirmationRemarks" = $4, "updatedAt" = $2
       WHERE "id" = $5`,
      [
        auth.user.userId,
        now,
        managerNotes?.trim() || existing.managerNotes,
        nextRemarks,
        id,
      ]
    );
    await query(
      `INSERT INTO "OrderLog" ("id", "orderId", "actorId", "actorName", "action", "details", "createdAt")
       VALUES ($1, $2, $3, $4, 'CONFIRMED', $5, $6)`,
      [
        generateId(),
        id,
        auth.user.userId,
        auth.user.name,
        confirmationRemarks?.trim() || managerNotes?.trim() || null,
        now,
      ]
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
    const nextRemarks =
      confirmationRemarks !== undefined
        ? confirmationRemarks.trim() || null
        : existing.confirmationRemarks;
    await tx.query(
      `UPDATE "Order"
       SET "status" = 'CANCELLED', "managerId" = $1, "managerNotes" = $2, "confirmationRemarks" = $3, "updatedAt" = NOW()
       WHERE "id" = $4`,
      [
        auth.user.userId,
        managerNotes?.trim() || existing.managerNotes,
        nextRemarks,
        id,
      ]
    );
    await tx.query(
      `INSERT INTO "OrderLog" ("id", "orderId", "actorId", "actorName", "action", "details", "createdAt")
       VALUES ($1, $2, $3, $4, 'CANCELLED', $5, NOW())`,
      [
        generateId(),
        id,
        auth.user.userId,
        auth.user.name,
        confirmationRemarks?.trim() || managerNotes?.trim() || null,
      ]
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
