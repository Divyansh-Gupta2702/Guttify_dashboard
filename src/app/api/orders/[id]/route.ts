import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { SHIPMENT_STATUSES } from "@/lib/constants";
import { handleOrderDispatched } from "@/lib/distribution";
import { parseJsonBody } from "@/lib/http";
import { type DbClient, pool, query, queryOne, withTransaction } from "@/lib/db";

const orderActionSchema = z.object({
  action: z.enum(["CONFIRM", "DISPATCH", "CANCEL", "UPDATE_SHIPMENT"]),
  shipmentStatus: z.enum(SHIPMENT_STATUSES).optional(),
  courierName: z.string().trim().max(120).optional(),
  trackingNumber: z.string().trim().max(120).optional(),
  managerNotes: z.string().trim().max(1000).optional(),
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
            ) AS "items"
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
    courierName: string | null;
    trackingNumber: string | null;
    confirmedAt: Date | null;
    managerNotes: string | null;
  }>(
    `SELECT "id", "status", "courierName", "trackingNumber", "confirmedAt", "managerNotes" FROM "Order" WHERE "id" = $1`,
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

  const { action, shipmentStatus, courierName, trackingNumber, managerNotes } = parsed.data;

  const role = auth.user.role;
  const actionAllowed =
    role === "ADMIN" ||
    (role === "CONFIRMATION_EXECUTIVE" &&
      (action === "CONFIRM" || action === "CANCEL")) ||
    (role === "DISPATCH_EXECUTIVE" && action === "DISPATCH") ||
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
    const order = await fetchOrderWithRelations(pool, id);
    if (role === "CONFIRMATION_EXECUTIVE" && order) {
      delete order.trackingNumber;
    }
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
    if (!courierName?.trim() || !trackingNumber?.trim()) {
      return NextResponse.json(
        { error: "Courier name and tracking number are required to dispatch." },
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
            trackingNumber.trim(),
            managerNotes?.trim() || existing.managerNotes,
            id,
          ]
        );
        const updated = await fetchOrderWithRelations(tx, id);
        const { assignedCount } = await handleOrderDispatched(tx);
        return { order: updated, assignedUnassignedCount: assignedCount };
      }
    );
    return NextResponse.json({ order, assignedUnassignedCount });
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
    const order = await fetchOrderWithRelations(pool, id);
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
    const updated = await fetchOrderWithRelations(tx, id);
    const { assignedCount } = await handleOrderDispatched(tx);
    return { order: updated, assignedUnassignedCount: assignedCount };
  });
  return NextResponse.json({ order, assignedUnassignedCount });
}
