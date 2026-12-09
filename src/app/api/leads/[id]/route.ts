import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { LEAD_STATUSES } from "@/lib/constants";
import { distributeUnassignedLeads } from "@/lib/distribution";
import { parseJsonBody } from "@/lib/http";
import { type DbClient, generateId, pool, queryOne, withTransaction } from "@/lib/db";
import {
  isValidIndianPincodeFormat,
  validatePincodeWithShiprocket,
} from "@/lib/shiprocket";

async function fetchLeadWithDetails(db: DbClient, leadId: string) {
  const res = await db.query(
    `SELECT l.*,
            CASE WHEN ua."id" IS NOT NULL THEN json_build_object('id', ua."id", 'name', ua."name", 'email', ua."email") ELSE NULL END AS "assignedAgent",
            COALESCE(
              (SELECT json_agg(
                json_build_object(
                  'id', cl."id",
                  'leadId', cl."leadId",
                  'agentId', cl."agentId",
                  'outcome', cl."outcome",
                  'notes', cl."notes",
                  'calledAt', cl."calledAt",
                  'agent', json_build_object('id', ca."id", 'name', ca."name")
                ) ORDER BY cl."calledAt" DESC
              ) FROM "CallLog" cl LEFT JOIN "User" ca ON ca."id" = cl."agentId" WHERE cl."leadId" = l."id"),
              '[]'::json
            ) AS "callLogs",
            (SELECT json_build_object(
              'id', o."id",
              'leadId', o."leadId",
              'agentId', o."agentId",
              'managerId', o."managerId",
              'productName', o."productName",
              'quantity', o."quantity",
              'totalAmount', o."totalAmount",
              'shippingAddress', o."shippingAddress",
              'shippingCity', o."shippingCity",
              'shippingState', o."shippingState",
              'shippingPincode', o."shippingPincode",
              'status', o."status",
              'courierName', o."courierName",
              'trackingNumber', o."trackingNumber",
              'managerNotes', o."managerNotes",
              'confirmedAt', o."confirmedAt",
              'dispatchedAt', o."dispatchedAt",
              'createdAt', o."createdAt",
              'updatedAt', o."updatedAt",
              'agent', CASE WHEN oa."id" IS NOT NULL THEN json_build_object('id', oa."id", 'name', oa."name") ELSE NULL END,
              'manager', CASE WHEN om."id" IS NOT NULL THEN json_build_object('id', om."id", 'name', om."name") ELSE NULL END,
              'items', COALESCE((SELECT json_agg(oi.*) FROM "OrderItem" oi WHERE oi."orderId" = o."id"), '[]'::json)
            )
            FROM "Order" o
            LEFT JOIN "User" oa ON oa."id" = o."agentId"
            LEFT JOIN "User" om ON om."id" = o."managerId"
            WHERE o."leadId" = l."id") AS "order"
     FROM "Lead" l
     LEFT JOIN "User" ua ON ua."id" = l."assignedAgentId"
     WHERE l."id" = $1`,
    [leadId]
  );
  return (res.rows[0] as { assignedAgentId: string | null } | undefined) ?? null;
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const lead = await fetchLeadWithDetails(pool, id);

  if (!lead) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  if (
    auth.user.role === "AGENT" &&
    lead.assignedAgentId !== auth.user.userId
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json({ lead });
}

const orderItemSchema = z.object({
  productId: z.string().max(100).optional(),
  productName: z.string().trim().min(1).max(200),
  quantity: z.number().int().min(1).max(1000).default(1),
  unitPrice: z.number().nonnegative().max(10_000_000),
});

const patchLeadSchema = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  callNotes: z.string().max(1000).optional(),
  assignedAgentId: z.string().max(100).nullable().optional(),
  order: z
    .object({
      items: z.array(orderItemSchema).min(1).max(50).optional(),
      productName: z.string().trim().min(1).max(200).optional(),
      quantity: z.number().int().min(1).max(1000).optional(),
      totalAmount: z.number().positive().max(10_000_000).optional(),
      shippingAddress: z.string().trim().min(2).max(500),
      shippingCity: z.string().trim().max(120).optional(),
      shippingState: z.string().trim().max(120).optional(),
      shippingPincode: z.string().trim().max(12).optional(),
    })
    .refine(
      (val) => Boolean(val.items?.length || val.productName),
      "At least one product is required."
    )
    .optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const existing = await queryOne<{
    id: string;
    status: string;
    assignedAgentId: string | null;
    orderId: string | null;
    orderStatus: string | null;
  }>(
    `SELECT l."id", l."status", l."assignedAgentId", o."id" AS "orderId", o."status" AS "orderStatus"
     FROM "Lead" l
     LEFT JOIN "Order" o ON o."leadId" = l."id"
     WHERE l."id" = $1`,
    [id]
  );

  if (!existing) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  if (
    auth.user.role === "AGENT" &&
    existing.assignedAgentId !== auth.user.userId
  ) {
    return NextResponse.json(
      { error: "You can only update leads assigned to you." },
      { status: 403 }
    );
  }

  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = patchLeadSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message || "Invalid update payload",
      },
      { status: 400 }
    );
  }

  const { status, callNotes, assignedAgentId, order } = parsed.data;

  if (
    assignedAgentId !== undefined &&
    auth.user.role !== "ADMIN" &&
    auth.user.role !== "TEAM_LEAD"
  ) {
    return NextResponse.json(
      { error: "Only managers or team leads can reassign leads." },
      { status: 403 }
    );
  }

  if (assignedAgentId) {
    const targetAgent = await queryOne<{
      id: string;
      role: string;
      approvalStatus: string;
      isActive: boolean;
    }>(
      `SELECT "id", "role", "approvalStatus", "isActive" FROM "User" WHERE "id" = $1`,
      [assignedAgentId]
    );
    if (
      !targetAgent ||
      targetAgent.role !== "AGENT" ||
      targetAgent.approvalStatus !== "APPROVED" ||
      !targetAgent.isActive
    ) {
      return NextResponse.json(
        { error: "Target agent must be an active, approved agent." },
        { status: 400 }
      );
    }
  }

  if (
    status === "WRONG_NUMBER" &&
    existing.orderId &&
    existing.orderStatus !== "CANCELLED"
  ) {
    return NextResponse.json(
      {
        error:
          "Cannot mark lead as Wrong Number while an active order exists. Cancel the order first.",
      },
      { status: 400 }
    );
  }

  if (status === "ORDER_SUBMITTED" && !existing.orderId && !order) {
    return NextResponse.json(
      {
        error:
          "Order details (at least one product, amount, and shipping address) are required.",
      },
      { status: 400 }
    );
  }

  if (order && existing.orderId) {
    if (existing.orderStatus === "DISPATCHED") {
      return NextResponse.json(
        { error: "Cannot edit an order that has already been dispatched." },
        { status: 400 }
      );
    }
    if (
      existing.orderStatus !== "CANCELLED" &&
      auth.user.role !== "AGENT"
    ) {
      return NextResponse.json(
        { error: "Only calling agents can edit submitted order details." },
        { status: 403 }
      );
    }
  }

  let validatedPincode: string | null = null;
  if (order) {
    const rawPin =
      order.shippingPincode?.trim() ||
      order.shippingAddress.match(/\b[1-9][0-9]{5}\b/)?.[0] ||
      "";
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
  }

  try {
    const updated = await withTransaction(async (tx) => {
      const updateData: Record<string, unknown> = {};

      if (status) {
        updateData.status = status;
      }

      if (assignedAgentId !== undefined) {
        updateData.assignedAgentId = assignedAgentId;
        updateData.assignedAt = assignedAgentId ? new Date() : null;
        if (assignedAgentId && existing.status === "NEW" && !status) {
          updateData.status = "ASSIGNED";
        }
      }

      if (Object.keys(updateData).length > 0) {
        const setClauses: string[] = [];
        const params: unknown[] = [];
        for (const [k, v] of Object.entries(updateData)) {
          params.push(v);
          setClauses.push(`"${k}" = $${params.length}`);
        }
        setClauses.push(`"updatedAt" = NOW()`);
        params.push(id);
        await tx.query(
          `UPDATE "Lead" SET ${setClauses.join(", ")} WHERE "id" = $${params.length}`,
          params
        );
      }

      if (status || callNotes?.trim()) {
        await tx.query(
          `INSERT INTO "CallLog" ("id", "leadId", "agentId", "outcome", "notes", "calledAt")
           VALUES ($1, $2, $3, $4, $5, NOW())`,
          [
            generateId(),
            id,
            auth.user.userId,
            status ?? existing.status,
            callNotes?.trim() || null,
          ]
        );
      }

      if (order) {
        const normalizedItems =
          order.items && order.items.length > 0
            ? order.items.map((item) => ({
                productId: item.productId || null,
                productName: item.productName.trim(),
                quantity: item.quantity,
                unitPrice: Number(item.unitPrice.toFixed(2)),
                lineTotal: Number((item.quantity * item.unitPrice).toFixed(2)),
              }))
            : [
                {
                  productId: null,
                  productName: (order.productName ?? "Product").trim(),
                  quantity: order.quantity ?? 1,
                  unitPrice: Number(
                    (
                      (order.totalAmount ?? 0) / Math.max(1, order.quantity ?? 1)
                    ).toFixed(2)
                  ),
                  lineTotal: Number((order.totalAmount ?? 0).toFixed(2)),
                },
              ];

        const totalQuantity = normalizedItems.reduce(
          (sum, item) => sum + item.quantity,
          0
        );
        const computedAmount = Number(
          normalizedItems
            .reduce((sum, item) => sum + item.lineTotal, 0)
            .toFixed(2)
        );
        const finalAmount =
          order.totalAmount && order.totalAmount > 0
            ? Number(order.totalAmount.toFixed(2))
            : computedAmount;

        if (finalAmount <= 0) {
          throw new Error("Order total amount must be greater than 0.");
        }

        const summaryProductName = normalizedItems
          .map((item) =>
            item.quantity > 1
              ? `${item.productName} (×${item.quantity})`
              : item.productName
          )
          .join(" + ");

        const orderAgentId = existing.assignedAgentId ?? auth.user.userId;
        const isReorder = existing.orderStatus === "CANCELLED";
        const savedOrderRes = await tx.query<{ id: string }>(
          `INSERT INTO "Order" (
             "id", "leadId", "agentId", "productName", "quantity", "totalAmount",
             "shippingAddress", "shippingCity", "shippingState", "shippingPincode",
             "status", "createdAt", "updatedAt"
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PENDING_CONFIRMATION', NOW(), NOW())
           ON CONFLICT ("leadId") DO UPDATE
           SET "productName" = EXCLUDED."productName",
               "quantity" = EXCLUDED."quantity",
               "totalAmount" = EXCLUDED."totalAmount",
               "shippingAddress" = EXCLUDED."shippingAddress",
               "shippingCity" = EXCLUDED."shippingCity",
               "shippingState" = EXCLUDED."shippingState",
               "shippingPincode" = EXCLUDED."shippingPincode",
               "status" = CASE WHEN $11::boolean THEN 'PENDING_CONFIRMATION' ELSE "Order"."status" END,
               "agentId" = CASE WHEN $11::boolean THEN EXCLUDED."agentId" ELSE "Order"."agentId" END,
               "managerId" = CASE WHEN $11::boolean THEN NULL ELSE "Order"."managerId" END,
               "confirmedAt" = CASE WHEN $11::boolean THEN NULL ELSE "Order"."confirmedAt" END,
               "dispatchedAt" = CASE WHEN $11::boolean THEN NULL ELSE "Order"."dispatchedAt" END,
               "courierName" = CASE WHEN $11::boolean THEN NULL ELSE "Order"."courierName" END,
               "trackingNumber" = CASE WHEN $11::boolean THEN NULL ELSE "Order"."trackingNumber" END,
               "managerNotes" = CASE WHEN $11::boolean THEN NULL ELSE "Order"."managerNotes" END,
               "updatedAt" = NOW()
           RETURNING "id"`,
          [
            generateId(),
            id,
            orderAgentId,
            summaryProductName,
            totalQuantity,
            finalAmount,
            order.shippingAddress.trim(),
            order.shippingCity?.trim() || null,
            order.shippingState?.trim() || null,
            validatedPincode,
            isReorder,
          ]
        );
        const savedOrderId = savedOrderRes.rows[0].id;

        await tx.query(`DELETE FROM "OrderItem" WHERE "orderId" = $1`, [savedOrderId]);
        for (const item of normalizedItems) {
          await tx.query(
            `INSERT INTO "OrderItem" ("id", "orderId", "productId", "productName", "quantity", "unitPrice", "lineTotal")
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              generateId(),
              savedOrderId,
              item.productId,
              item.productName,
              item.quantity,
              item.unitPrice,
              item.lineTotal,
            ]
          );
        }
      }

      if (
        (status === "WRONG_NUMBER" && existing.status !== "WRONG_NUMBER") ||
        (assignedAgentId !== undefined &&
          assignedAgentId !== existing.assignedAgentId &&
          existing.assignedAgentId !== null)
      ) {
        await distributeUnassignedLeads(tx);
      }

      return fetchLeadWithDetails(tx, id);
    });

    return NextResponse.json({ lead: updated });
  } catch (err) {
    const message =
      process.env.NODE_ENV === "production"
        ? "Failed to update lead."
        : err instanceof Error
          ? err.message
          : "Failed to update lead.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
