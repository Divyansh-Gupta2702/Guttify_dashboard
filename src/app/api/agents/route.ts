import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, requireSession } from "@/lib/auth";
import { distributeUnassignedLeads } from "@/lib/distribution";
import { generateId, pool, query, queryOne, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/http";
import { isPrivateOrLoopbackIp, normalizeIp } from "@/lib/ip";
import { expireOfflineAgents, isAgentOnline } from "@/lib/presence";

export async function GET() {
  const auth = await requireSession(["ADMIN", "TEAM_LEAD"]);
  if (auth.errorResponse) return auth.errorResponse;

  await expireOfflineAgents(pool);

  const rowsRes = await query<{
    id: string;
    name: string;
    email: string | null;
    registeredIp: string | null;
    lastLoginIp: string | null;
    approvalStatus: string;
    role: string;
    isActive: boolean;
    pausedByManager: boolean;
    lastSeenAt: Date | null;
    leadsAllowed: number | null;
    dailyTargetAmount: number;
    monthlyTargetAmount: number;
    pendingPasswordHash: string | null;
    passwordResetRequestedAt: Date | null;
    createdAt: Date;
    assignedLeadsCount: number;
    submittedOrdersCount: number;
  }>(
    `SELECT u."id", u."name", u."email", u."registeredIp", u."lastLoginIp",
            u."approvalStatus", u."role", u."isActive", u."pausedByManager",
            u."lastSeenAt", u."leadsAllowed", u."dailyTargetAmount", u."monthlyTargetAmount",
            u."pendingPasswordHash", u."passwordResetRequestedAt", u."createdAt",
            (SELECT COUNT(*)::int FROM "Lead" l
             LEFT JOIN "Order" o ON o."leadId" = l."id"
             WHERE l."assignedAgentId" = u."id"
               AND l."status" <> 'WRONG_NUMBER'
               AND (o."id" IS NULL OR o."status" <> 'DISPATCHED')) AS "assignedLeadsCount",
            (SELECT COUNT(*)::int FROM "Order" o2 WHERE o2."agentId" = u."id") AS "submittedOrdersCount"
     FROM "User" u
     WHERE u."role" = 'AGENT'
     ORDER BY u."isActive" DESC, u."createdAt" ASC`
  );

  const agents = rowsRes.rows.map(
    ({ pendingPasswordHash, assignedLeadsCount, submittedOrdersCount, ...rest }) => ({
      ...rest,
      _count: {
        assignedLeads: assignedLeadsCount,
        submittedOrders: submittedOrdersCount,
      },
      isOnline: isAgentOnline(rest.lastSeenAt),
      hasPendingPasswordReset: Boolean(pendingPasswordHash),
    })
  );

  return NextResponse.json({ agents });
}

const createAgentSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Agent name must be at least 2 characters.")
    .max(100, "Agent name must be at most 100 characters."),
  registeredIp: z.string().trim().min(1, "IP address is required.").max(64),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters.")
    .max(128, "Password must be at most 128 characters."),
  leadsAllowed: z.number().int().min(0).max(100_000).nullable().optional(),
  dailyTargetAmount: z.number().min(0).max(10_000_000).optional(),
  monthlyTargetAmount: z.number().min(0).max(100_000_000).optional(),
});

export async function POST(request: Request) {
  const auth = await requireSession(["ADMIN"]);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = createAgentSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Valid IP address and password (min 6 chars) are required.",
      },
      { status: 400 }
    );
  }

  const registeredIp = normalizeIp(parsed.data.registeredIp);
  if (!isPrivateOrLoopbackIp(registeredIp)) {
    return NextResponse.json(
      {
        error:
          "Enter a valid private IPv4 address (192.168.x.x, 10.x.x.x, 172.16-31.x.x, or 127.0.0.1).",
      },
      { status: 400 }
    );
  }

  const existing = await queryOne<{ id: string; approvalStatus: string }>(
    `SELECT "id", "approvalStatus" FROM "User" WHERE "registeredIp" = $1`,
    [registeredIp]
  );
  if (existing) {
    if (existing.approvalStatus === "LEFT") {
      await query(
        `UPDATE "User" SET "registeredIp" = NULL, "updatedAt" = NOW() WHERE "id" = $1`,
        [existing.id]
      );
    } else {
      return NextResponse.json(
        { error: `An agent with IP ${registeredIp} already exists.` },
        { status: 409 }
      );
    }
  }

  const name = parsed.data.name.trim();
  const passwordHash = await hashPassword(parsed.data.password);
  const { agent, assignedUnassignedCount } = await withTransaction(
    async (tx) => {
      const createdRes = await tx.query(
        `INSERT INTO "User" (
           "id", "name", "email", "registeredIp", "passwordHash", "role",
           "approvalStatus", "isActive", "pausedByManager", "lastSeenAt",
           "leadsAllowed", "dailyTargetAmount", "monthlyTargetAmount", "createdAt", "updatedAt"
         ) VALUES ($1, $2, NULL, $3, $4, 'AGENT', 'APPROVED', false, false, NULL, $5, $6, $7, NOW(), NOW())
         RETURNING "id", "name", "email", "registeredIp", "role", "isActive", "pausedByManager", "leadsAllowed", "dailyTargetAmount", "monthlyTargetAmount", "createdAt"`,
        [
          generateId(),
          name,
          registeredIp,
          passwordHash,
          parsed.data.leadsAllowed ?? null,
          parsed.data.dailyTargetAmount ?? 5000,
          parsed.data.monthlyTargetAmount ?? 150000,
        ]
      );

      const { assignedCount } = await distributeUnassignedLeads(tx);
      return { agent: createdRes.rows[0], assignedUnassignedCount: assignedCount };
    }
  );

  return NextResponse.json(
    { agent, assignedUnassignedCount },
    { status: 201 }
  );
}
