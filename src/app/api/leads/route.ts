import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { assignLeadRoundRobin } from "@/lib/distribution";
import { parseJsonBody } from "@/lib/http";
import { emitRealtimeEvent } from "@/lib/events";
import { generateId, query, queryOne, withTransaction } from "@/lib/db";

export async function GET(request: Request) {
  const auth = await requireSession(["ADMIN", "TEAM_LEAD", "AGENT"]);
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");
  const source = searchParams.get("source");
  const search = searchParams.get("search")?.trim();
  const agentIdParam = searchParams.get("agentId");
  const hasOrderParam = searchParams.get("hasOrder");
  const callbacksDue = searchParams.get("callbacksDue") === "true";
  const dateParam = searchParams.get("date");
  const page = Math.min(1000, Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1));
  const pageSize = Math.min(
    200,
    Math.max(1, parseInt(searchParams.get("pageSize") || "50", 10) || 50)
  );

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (auth.user.role === "AGENT") {
    params.push(auth.user.userId);
    conditions.push(`l."assignedAgentId" = $${params.length}`);
  } else if (agentIdParam === "UNASSIGNED") {
    conditions.push(`l."assignedAgentId" IS NULL`);
  } else if (agentIdParam) {
    params.push(agentIdParam);
    conditions.push(`l."assignedAgentId" = $${params.length}`);
  }

  if (status && status !== "ALL") {
    params.push(status);
    conditions.push(`l."status" = $${params.length}`);
  }

  if (source && source !== "ALL") {
    params.push(source);
    conditions.push(`l."source" = $${params.length}`);
  }

  if (hasOrderParam === "false") {
    conditions.push(`NOT EXISTS (SELECT 1 FROM "Order" o WHERE o."leadId" = l."id")`);
  }

  if (callbacksDue) {
    conditions.push(
      `l."status" = 'CALLBACK_SCHEDULED' AND l."callbackAt" IS NOT NULL AND l."callbackAt" <= (DATE_TRUNC('day', NOW()) + INTERVAL '1 day')`
    );
  }

  if (dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
    const [y, m, d] = dateParam.split("-").map(Number);
    const startOfDay = new Date(y, m - 1, d, 0, 0, 0, 0);
    const endOfDay = new Date(y, m - 1, d, 23, 59, 59, 999);
    params.push(startOfDay);
    conditions.push(`l."receivedAt" >= $${params.length}`);
    params.push(endOfDay);
    conditions.push(`l."receivedAt" <= $${params.length}`);
  }

  if (search) {
    params.push(`%${search}%`);
    const p = `$${params.length}`;
    conditions.push(
      `(l."name" ILIKE ${p} OR l."phone" ILIKE ${p} OR l."email" ILIKE ${p} OR l."campaignName" ILIKE ${p} OR l."city" ILIKE ${p} OR l."disease" ILIKE ${p})`
    );
  }

  const whereSql =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  const offset = (page - 1) * pageSize;

  const [leadsRes, countRow] = await Promise.all([
    query(
      `SELECT l.*,
              u."id" AS "agent_id", u."name" AS "agent_name", u."email" AS "agent_email",
              o."id" AS "order_id", o."status" AS "order_status", o."productName" AS "order_productName",
              o."quantity" AS "order_quantity", o."totalAmount" AS "order_totalAmount", o."trackingNumber" AS "order_trackingNumber",
              COALESCE(clc."cnt", 0)::int AS "callLogsCount",
              CASE
                WHEN LENGTH(REGEXP_REPLACE(l."phone", '\D', '', 'g')) >= 10 THEN (
                  SELECT COUNT(*)::int FROM "Lead" l2
                  WHERE l2."id" <> l."id"
                    AND RIGHT(REGEXP_REPLACE(l2."phone", '\D', '', 'g'), 10) = RIGHT(REGEXP_REPLACE(l."phone", '\D', '', 'g'), 10)
                )
                ELSE 0
              END AS "repeatLeadsCount"
       FROM "Lead" l
       LEFT JOIN "User" u ON u."id" = l."assignedAgentId"
       LEFT JOIN LATERAL (
         SELECT * FROM "Order" WHERE "leadId" = l."id"
         ORDER BY "createdAt" DESC LIMIT 1
       ) o ON true
       LEFT JOIN (
         SELECT "leadId", COUNT(*)::int AS "cnt"
         FROM "CallLog"
         GROUP BY "leadId"
       ) clc ON clc."leadId" = l."id"
       ${whereSql}
       ORDER BY l."receivedAt" DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, pageSize, offset]
    ),
    queryOne<{ count: number }>(
      `SELECT COUNT(*)::int AS "count"
       FROM "Lead" l
       ${whereSql}`,
      params
    ),
  ]);

  const leads = leadsRes.rows.map((row) => {
    const {
      agent_id,
      agent_name,
      agent_email,
      order_id,
      order_status,
      order_productName,
      order_quantity,
      order_totalAmount,
      order_trackingNumber,
      callLogsCount,
      ...leadFields
    } = row as Record<string, unknown>;
    return {
      ...leadFields,
      assignedAgent: agent_id
        ? { id: agent_id, name: agent_name, email: agent_email }
        : null,
      order: order_id
        ? {
            id: order_id,
            status: order_status,
            productName: order_productName,
            quantity: order_quantity,
            totalAmount: order_totalAmount,
            ...(auth.user.role === "AGENT" ||
            auth.user.role === "CONFIRMATION_EXECUTIVE"
              ? {}
              : { trackingNumber: order_trackingNumber }),
          }
        : null,
      _count: { callLogs: callLogsCount ?? 0 },
    };
  });
  const total = countRow?.count ?? 0;

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return NextResponse.json({ leads, total, page, pageSize, totalPages });
}

const createLeadSchema = z.object({
  name: z.string().trim().min(1).max(120),
  phone: z.string().trim().regex(/^\d{10}$/, "Phone number must be 10 digits."),
  email: z.string().trim().email().max(254).optional().or(z.literal("")),
  source: z.string().trim().max(80).optional(),
  campaignName: z.string().trim().max(200).optional(),
  formName: z.string().trim().max(200).optional(),
  city: z.string().trim().max(120).optional(),
  disease: z.string().trim().max(1000).optional(),
  notes: z.string().trim().max(1000).optional(),
});

export async function POST(request: Request) {
  const auth = await requireSession(["ADMIN"]);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = createLeadSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Lead name and a valid 10-digit mobile number are required." },
      { status: 400 }
    );
  }

  const created = await withTransaction(async (tx) => {
    const leadId = generateId();
    await tx.query(
      `INSERT INTO "Lead" (
         "id", "source", "name", "phone", "email", "campaignName",
         "formName", "city", "disease", "notes", "status", "receivedAt", "createdAt", "updatedAt"
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'NEW', NOW(), NOW(), NOW())`,
      [
        leadId,
        parsed.data.source?.trim() || "MANUAL",
        parsed.data.name.trim(),
        parsed.data.phone.trim(),
        parsed.data.email ? parsed.data.email.trim() : null,
        parsed.data.campaignName?.trim() || null,
        parsed.data.formName?.trim() || null,
        parsed.data.city?.trim() || null,
        parsed.data.disease?.trim() || null,
        parsed.data.notes?.trim() || null,
      ]
    );

    await assignLeadRoundRobin(tx, leadId);

    const rowRes = await tx.query(
      `SELECT l.*, u."id" AS "agent_id", u."name" AS "agent_name", u."email" AS "agent_email"
       FROM "Lead" l
       LEFT JOIN "User" u ON u."id" = l."assignedAgentId"
       WHERE l."id" = $1`,
      [leadId]
    );
    const row = rowRes.rows[0] as Record<string, unknown> | undefined;
    if (!row) return null;
    const { agent_id, agent_name, agent_email, ...leadFields } = row;
    return {
      ...leadFields,
      assignedAgent: agent_id
        ? { id: agent_id, name: agent_name, email: agent_email }
        : null,
    };
  });

  emitRealtimeEvent("leads", "created");
  return NextResponse.json({ lead: created }, { status: 201 });
}
