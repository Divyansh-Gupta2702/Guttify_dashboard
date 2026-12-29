import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { generateId, query, queryOne, withTransaction } from "@/lib/db";
import { emitRealtimeEvent } from "@/lib/events";
import { parseJsonBody } from "@/lib/http";
import {
  isValidIndianPincodeFormat,
  validatePincodeWithShiprocket,
} from "@/lib/shiprocket";

let orderColumnsEnsured = false;

async function ensureConfirmationRemarksColumn() {
  if (orderColumnsEnsured) return;
  await query(
    `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "confirmationRemarks" TEXT`
  );
  await query(
    `ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "orderSource" TEXT`
  );
  orderColumnsEnsured = true;
}

export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;
  await ensureConfirmationRemarksColumn();

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");
  const shipmentStatus = searchParams.get("shipmentStatus");
  const stuck = searchParams.get("stuck") === "true";
  const search = searchParams.get("search")?.trim();
  const page = Math.min(1000, Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1));
  const pageSize = Math.min(
    200,
    Math.max(1, parseInt(searchParams.get("pageSize") || "50", 10) || 50)
  );

  const conditions: string[] = [];
  const params: unknown[] = [];
  if (auth.user.role === "AGENT") {
    params.push(auth.user.userId);
    conditions.push(`o."agentId" = $${params.length}`);
  }
  if (status && status !== "ALL") {
    params.push(status);
    conditions.push(`o."status" = $${params.length}`);
  }
  if (shipmentStatus && shipmentStatus !== "ALL") {
    params.push(shipmentStatus);
    conditions.push(`o."shipmentStatus" = $${params.length}`);
  }
  if (stuck) {
    conditions.push(
      `o."status" = 'DISPATCHED' AND COALESCE(o."shipmentStatus", 'IN_TRANSIT') = 'IN_TRANSIT' AND COALESCE(o."dispatchedAt", o."createdAt") < NOW() - INTERVAL '5 days'`
    );
  }
  if (search) {
    params.push(`%${search}%`);
    const term = `$${params.length}`;
    const trackingSearch =
      auth.user.role === "AGENT" || auth.user.role === "CONFIRMATION_EXECUTIVE"
        ? ""
        : ` OR o."trackingNumber" ILIKE ${term}`;
    conditions.push(
      `(l."name" ILIKE ${term} OR l."phone" ILIKE ${term} OR l."email" ILIKE ${term}
        OR l."city" ILIKE ${term} OR o."shippingArea" ILIKE ${term}
        OR o."productName" ILIKE ${term}
        ${trackingSearch} OR o."shippingPincode" ILIKE ${term}
        OR EXISTS (SELECT 1 FROM "OrderItem" oi WHERE oi."orderId" = o."id" AND oi."productName" ILIKE ${term}))`
    );
  }
  const whereSql =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const offset = (page - 1) * pageSize;

  const [ordersRes, countRow] = await Promise.all([
    query(
      `SELECT o.*,
              l."id" AS "lead_id", l."name" AS "lead_name", l."phone" AS "lead_phone",
              l."email" AS "lead_email", l."city" AS "lead_city", l."campaignName" AS "lead_campaignName",
              a."id" AS "agent_id", a."name" AS "agent_name", a."email" AS "agent_email",
              m."id" AS "manager_id", m."name" AS "manager_name",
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
       ${whereSql}
       ORDER BY o."createdAt" DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    ),
    queryOne<{ count: number }>(
      `SELECT COUNT(*)::int AS "count"
       FROM "Order" o
       LEFT JOIN "Lead" l ON l."id" = o."leadId"
       ${whereSql}`,
      params
    ),
  ]);

  const orders = ordersRes.rows.map((row) => {
    const {
      lead_id,
      lead_name,
      lead_phone,
      lead_email,
      lead_city,
      lead_campaignName,
      agent_id,
      agent_name,
      agent_email,
      manager_id,
      manager_name,
      ...orderFields
    } = row as Record<string, unknown>;
    const safeOrderFields = { ...orderFields };
    if (
      auth.user.role === "AGENT" ||
      auth.user.role === "CONFIRMATION_EXECUTIVE"
    ) {
      delete safeOrderFields.trackingNumber;
      delete safeOrderFields.logs;
    }
    if (auth.user.role === "CONFIRMATION_EXECUTIVE") {
      delete safeOrderFields.courierName;
    }
    return {
      ...safeOrderFields,
      lead: lead_id
        ? {
            id: lead_id,
            name: lead_name,
            phone: lead_phone,
            email: lead_email,
            city: lead_city,
            campaignName: lead_campaignName,
          }
        : null,
      agent: agent_id
        ? { id: agent_id, name: agent_name, email: agent_email }
        : null,
      manager: manager_id ? { id: manager_id, name: manager_name } : null,
    };
  });
  const total = countRow?.count ?? 0;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return NextResponse.json({ orders, total, page, pageSize, totalPages });
}

const manualOrderSchema = z.object({
  lead: z.object({
    name: z.string().trim().min(1).max(120),
    phone: z.string().trim().regex(/^\d{10}$/, "Phone number must be 10 digits."),
    email: z.string().trim().email().max(254).optional().or(z.literal("")),
    disease: z.string().trim().max(1000).optional(),
    notes: z.string().trim().max(1000).optional(),
  }),
  order: z.object({
    items: z
      .array(
        z.object({
          productId: z.string().optional(),
          productName: z.string().trim().min(1).max(200),
          quantity: z.number().int().min(1).max(500),
          unitPrice: z.number().min(0).max(1_000_000),
        })
      )
      .min(1),
    totalAmount: z.number().positive().max(10_000_000),
    shippingAddress: z.string().trim().min(2).max(1000),
    shippingArea: z.string().trim().max(200).optional(),
    shippingCity: z.string().trim().min(2).max(120).optional(),
    shippingState: z.string().trim().min(2).max(120).optional(),
    shippingPincode: z.string().trim().max(16).optional(),
    paymentMethod: z.enum(["COD", "PREPAID"]).optional(),
    tokenAmount: z.number().min(0).max(10_000_000).optional(),
    orderSource: z.string().trim().max(80).optional(),
  }),
});

export async function POST(request: Request) {
  const auth = await requireSession(["AGENT", "ADMIN", "TEAM_LEAD"]);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = manualOrderSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Lead name, 10-digit mobile number, and valid order details are required." },
      { status: 400 }
    );
  }

  const { lead, order } = parsed.data;
  const rawPin =
    order.shippingPincode?.trim() ||
    order.shippingAddress.match(/\b[1-9][0-9]{5}\b/)?.[0] ||
    "";
  if (!isValidIndianPincodeFormat(rawPin)) {
    return NextResponse.json(
      { error: "Delivery pincode must be a valid 6-digit Indian pincode." },
      { status: 400 }
    );
  }
  const pinCheck = await validatePincodeWithShiprocket(rawPin);
  if (pinCheck.configured && !pinCheck.valid) {
    return NextResponse.json(
      { error: pinCheck.message || "Invalid delivery pincode in Shiprocket." },
      { status: 400 }
    );
  }

  const normalizedItems = order.items.map((item) => ({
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

  const paymentMethod = order.paymentMethod === "PREPAID" ? "PREPAID" : "COD";
  const tokenAmount =
    paymentMethod === "PREPAID"
      ? 0
      : Number((order.tokenAmount ?? 0).toFixed(2));
  if (tokenAmount > finalAmount) {
    return NextResponse.json(
      { error: "Token money cannot exceed the final order amount." },
      { status: 400 }
    );
  }

  const summaryProductName = normalizedItems
    .map((i) => (i.quantity > 1 ? `${i.productName} (×${i.quantity})` : i.productName))
    .join(" + ");

  try {
    await ensureConfirmationRemarksColumn();
    const created = await withTransaction(async (tx) => {
      const leadId = generateId();
      const orderId = generateId();

      await tx.query(
        `INSERT INTO "Lead" (
           "id", "source", "name", "phone", "email", "city", "disease", "notes",
           "status", "assignedAgentId", "assignedAt", "receivedAt", "createdAt", "updatedAt"
         ) VALUES ($1, 'MANUAL', $2, $3, $4, $5, $6, $7, 'ORDER_SUBMITTED', $8, NOW(), NOW(), NOW(), NOW())`,
        [
          leadId,
          lead.name.trim(),
          lead.phone.trim(),
          lead.email ? lead.email.trim() : null,
          order.shippingCity?.trim() || null,
          lead.disease?.trim() || null,
          lead.notes?.trim() || null,
          auth.user.userId,
        ]
      );

      await tx.query(
        `INSERT INTO "Order" (
           "id", "leadId", "agentId", "productName", "quantity", "totalAmount",
           "shippingAddress", "shippingArea", "shippingCity", "shippingState", "shippingPincode",
           "paymentMethod", "tokenAmount", "orderSource", "status", "createdAt", "updatedAt"
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, 'PENDING_CONFIRMATION', NOW(), NOW())`,
        [
          orderId,
          leadId,
          auth.user.userId,
          summaryProductName,
          totalQuantity,
          finalAmount,
          order.shippingAddress.trim(),
          order.shippingArea?.trim() || null,
          order.shippingCity?.trim() || null,
          order.shippingState?.trim() || null,
          rawPin,
          paymentMethod,
          tokenAmount,
          order.orderSource?.trim() || null,
        ]
      );

      for (const item of normalizedItems) {
        await tx.query(
          `INSERT INTO "OrderItem" ("id", "orderId", "productId", "productName", "quantity", "unitPrice", "lineTotal")
           VALUES ($1, $2, $3, $4, $5, $6, $7)`,
          [
            generateId(),
            orderId,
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
         VALUES ($1, $2, $3, $4, 'PLACED', $5, NOW())`,
        [
          generateId(),
          orderId,
          auth.user.userId,
          auth.user.name,
          `${summaryProductName} • ₹${finalAmount}`,
        ]
      );

      return { id: orderId, leadId };
    });

    emitRealtimeEvent("leads", "created");
    emitRealtimeEvent("orders", "created");

    return NextResponse.json(created, { status: 201 });
  } catch (err) {
    console.error("Failed to punch manual order:", err);
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to punch manual order.",
      },
      { status: 500 }
    );
  }
}
