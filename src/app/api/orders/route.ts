import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { query, queryOne } from "@/lib/db";

export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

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
