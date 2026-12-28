import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, requireSession } from "@/lib/auth";
import { distributeUnassignedLeads } from "@/lib/distribution";
import { parseJsonBody } from "@/lib/http";
import { emitRealtimeEvent } from "@/lib/events";
import { isPrivateOrLoopbackIp, normalizeIp } from "@/lib/ip";
import { USER_ROLES } from "@/lib/constants";
import { isAgentOnline } from "@/lib/presence";
import { query, queryOne, withTransaction } from "@/lib/db";

const patchAgentSchema = z.object({
  isActive: z.boolean().optional(),
  name: z.string().trim().min(2).max(100).optional(),
  email: z.string().trim().email().nullable().optional(),
  role: z
    .enum([
      USER_ROLES.AGENT,
      USER_ROLES.CONFIRMATION_EXECUTIVE,
      USER_ROLES.DISPATCH_EXECUTIVE,
      USER_ROLES.LOGISTICS_EXECUTIVE,
      USER_ROLES.TEAM_LEAD,
    ])
    .optional(),
  registeredIp: z.string().trim().min(3).max(64).nullable().optional(),
  reassignOpenLeadsTo: z.string().nullable().optional(),
  approvalStatus: z.enum(["PENDING", "APPROVED", "REJECTED", "LEFT"]).optional(),
  leadsAllowed: z.number().int().min(0).max(100_000).nullable().optional(),
  dailyTargetAmount: z.number().min(0).max(10_000_000).optional(),
  monthlyTargetAmount: z.number().min(0).max(100_000_000).optional(),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters.")
    .max(128, "Password must be at most 128 characters.")
    .optional(),
  passwordResetAction: z.enum(["APPROVE", "DECLINE"]).optional(),
});

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(["ADMIN", "TEAM_LEAD"]);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const agent = await queryOne<{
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
    passwordResetRequestedAt: Date | null;
    createdAt: Date;
    assignedLeadsCount: number;
    submittedOrdersCount: number;
  }>(
    `SELECT u."id", u."name", u."email", u."registeredIp", u."lastLoginIp", u."approvalStatus",
            u."role", u."isActive", u."pausedByManager", u."lastSeenAt", u."leadsAllowed",
            u."dailyTargetAmount", u."monthlyTargetAmount", u."passwordResetRequestedAt", u."createdAt",
            (SELECT COUNT(*)::int FROM "Lead" l WHERE l."assignedAgentId" = u."id") AS "assignedLeadsCount",
            (SELECT COUNT(*)::int FROM "Order" o WHERE o."agentId" = u."id") AS "submittedOrdersCount"
     FROM "User" u
     WHERE u."id" = $1`,
    [id]
  );

  if (!agent || (auth.user.role === "TEAM_LEAD" && agent.role !== "AGENT")) {
    return NextResponse.json({ error: "Team member not found" }, { status: 404 });
  }

  const [recentLeadsRes, recentOrdersRes] = await Promise.all([
    query<{
      id: string;
      name: string;
      phone: string | null;
      status: string;
      createdAt: Date;
    }>(
      `SELECT "id", "name", "phone", "status", "createdAt"
       FROM "Lead"
       WHERE "assignedAgentId" = $1
       ORDER BY "createdAt" DESC
       LIMIT 10`,
      [id]
    ),
    query<{
      id: string;
      productName: string;
      totalAmount: number;
      status: string;
      createdAt: Date;
    }>(
      `SELECT "id", "productName", "totalAmount", "status", "createdAt"
       FROM "Order"
       WHERE "agentId" = $1
       ORDER BY "createdAt" DESC
       LIMIT 10`,
      [id]
    ),
  ]);

  return NextResponse.json({
    agent: {
      ...agent,
      isOnline: isAgentOnline(agent.lastSeenAt),
      hasPendingPasswordReset: Boolean(agent.passwordResetRequestedAt),
      _count: {
        assignedLeads: agent.assignedLeadsCount,
        submittedOrders: agent.submittedOrdersCount,
      },
      recentLeads: recentLeadsRes.rows,
      recentOrders: recentOrdersRes.rows,
    },
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(["ADMIN", "TEAM_LEAD"]);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = patchAgentSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid payload" },
      { status: 400 }
    );
  }

  if (
    auth.user.role === "TEAM_LEAD" &&
    Object.entries(parsed.data).some(
      ([key, value]) => key !== "isActive" && value !== undefined
    )
  ) {
    return NextResponse.json(
      { error: "Team Leads can only pause or resume agents." },
      { status: 403 }
    );
  }

  const existing = await queryOne<{
    id: string;
    role: string;
    registeredIp: string | null;
    lastSeenAt: Date | null;
    pendingPasswordHash: string | null;
  }>(
    `SELECT "id", "role", "registeredIp", "lastSeenAt", "pendingPasswordHash" FROM "User" WHERE "id" = $1`,
    [id]
  );
  if (!existing || (auth.user.role === "TEAM_LEAD" && existing.role !== "AGENT")) {
    return NextResponse.json({ error: "Team member not found" }, { status: 404 });
  }
  if (existing.role === "ADMIN") {
    return NextResponse.json(
      { error: "Admin accounts cannot be modified here." },
      { status: 403 }
    );
  }

  const onlineNow = isAgentOnline(existing.lastSeenAt);
  const nextData: Record<string, unknown> = {};
  let revokeSessions = false;

  if (parsed.data.name) {
    const trimmedName = parsed.data.name.trim();
    const nameConflict = await queryOne<{ id: string }>(
      `SELECT "id" FROM "User"
       WHERE LOWER("name") = LOWER($1)
         AND "approvalStatus" IN ('APPROVED', 'PENDING')
         AND "id" <> $2`,
      [trimmedName, id]
    );
    if (nameConflict) {
      return NextResponse.json(
        { error: `An account named "${trimmedName}" already exists.` },
        { status: 409 }
      );
    }
    nextData.name = trimmedName;
  }
  if (parsed.data.email !== undefined) {
    nextData.email = parsed.data.email ? parsed.data.email.trim().toLowerCase() : null;
  }
  if (parsed.data.role) {
    nextData.role = parsed.data.role;
    revokeSessions = true;
  }
  if (parsed.data.registeredIp !== undefined) {
    if (parsed.data.registeredIp === null) {
      nextData.registeredIp = null;
    } else {
      const normalizedIp = normalizeIp(parsed.data.registeredIp);
      if (!isPrivateOrLoopbackIp(normalizedIp)) {
        return NextResponse.json(
          {
            error:
              "Enter a valid private IPv4 address (192.168.x.x, 10.x.x.x, 172.16-31.x.x, or 127.0.0.1).",
          },
          { status: 400 }
        );
      }
      const conflict = await queryOne<{ id: string; name: string }>(
        `SELECT "id", "name"
         FROM "User"
         WHERE "registeredIp" = $1
           AND "approvalStatus" IN ('APPROVED', 'PENDING')
           AND "id" <> $2`,
        [normalizedIp, id]
      );
      if (conflict) {
        return NextResponse.json(
          {
            error: `IP ${normalizedIp} is already assigned to ${conflict.name}.`,
          },
          { status: 409 }
        );
      }
      nextData.registeredIp = normalizedIp;
    }
  }
  if (parsed.data.approvalStatus) {
    nextData.approvalStatus = parsed.data.approvalStatus;
    if (
      parsed.data.approvalStatus === "APPROVED" &&
      parsed.data.isActive === undefined
    ) {
      nextData.pausedByManager = false;
      nextData.isActive = onlineNow;
    }
    if (
      parsed.data.approvalStatus === "REJECTED" ||
      parsed.data.approvalStatus === "LEFT"
    ) {
      nextData.isActive = false;
      nextData.pausedByManager = true;
      if (parsed.data.approvalStatus === "REJECTED") {
        nextData.registeredIp = null;
      }
      revokeSessions = true;
    }
  }
  if (parsed.data.isActive !== undefined) {
    if (parsed.data.isActive === false) {
      // Manager explicitly paused the agent; only Manager can allow them back
      nextData.isActive = false;
      nextData.pausedByManager = true;
      revokeSessions = true;
    } else {
      // Manager allows agent back into the pool; activates immediately if online
      nextData.pausedByManager = false;
      nextData.isActive = onlineNow;
    }
  }
  if (parsed.data.leadsAllowed !== undefined) {
    nextData.leadsAllowed = parsed.data.leadsAllowed;
  }
  if (parsed.data.dailyTargetAmount !== undefined) {
    nextData.dailyTargetAmount = parsed.data.dailyTargetAmount;
  }
  if (parsed.data.monthlyTargetAmount !== undefined) {
    nextData.monthlyTargetAmount = parsed.data.monthlyTargetAmount;
  }

  if (parsed.data.password) {
    nextData.passwordHash = await hashPassword(parsed.data.password);
    nextData.pendingPasswordHash = null;
    nextData.passwordResetRequestedAt = null;
    revokeSessions = true;
  } else if (parsed.data.passwordResetAction === "APPROVE") {
    if (!existing.pendingPasswordHash) {
      return NextResponse.json(
        { error: "No pending password reset request for this agent." },
        { status: 400 }
      );
    }
    nextData.passwordHash = existing.pendingPasswordHash;
    nextData.pendingPasswordHash = null;
    nextData.passwordResetRequestedAt = null;
    revokeSessions = true;
  } else if (parsed.data.passwordResetAction === "DECLINE") {
    nextData.pendingPasswordHash = null;
    nextData.passwordResetRequestedAt = null;
  }

  const setClauses: string[] = [];
  const params: unknown[] = [];
  for (const [key, val] of Object.entries(nextData)) {
    params.push(val);
    setClauses.push(`"${key}" = $${params.length}`);
  }
  if (revokeSessions) {
    setClauses.push(`"tokenVersion" = "tokenVersion" + 1`);
  }
  setClauses.push(`"updatedAt" = NOW()`);
  params.push(id);

  const { agent, assignedUnassignedCount } = await withTransaction(
    async (tx) => {
      if (parsed.data.approvalStatus === "APPROVED" && existing.registeredIp) {
        await tx.query(
          `UPDATE "User"
           SET "registeredIp" = NULL, "updatedAt" = NOW()
           WHERE "registeredIp" = $1 AND "approvalStatus" = 'LEFT' AND "id" <> $2`,
          [existing.registeredIp, id]
        );
      }
      const updatedRes = await tx.query<{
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
        passwordResetRequestedAt: Date | null;
        createdAt: Date;
      }>(
        `UPDATE "User"
         SET ${setClauses.join(", ")}
         WHERE "id" = $${params.length}
         RETURNING "id", "name", "email", "registeredIp", "lastLoginIp", "approvalStatus",
                   "role", "isActive", "pausedByManager", "lastSeenAt", "leadsAllowed",
                   "dailyTargetAmount", "monthlyTargetAmount", "passwordResetRequestedAt", "createdAt"`,
        params
      );
      const updated = updatedRes.rows[0];

      if (parsed.data.reassignOpenLeadsTo !== undefined) {
        const targetAgentId = parsed.data.reassignOpenLeadsTo;
        await tx.query(
          `UPDATE "Lead"
           SET "assignedAgentId" = $1,
               "assignedAt" = CASE WHEN $1::text IS NULL THEN NULL ELSE NOW() END,
               "status" = CASE
                 WHEN $1::text IS NULL AND "status" = 'ASSIGNED' THEN 'NEW'
                 WHEN $1::text IS NOT NULL AND "status" = 'NEW' THEN 'ASSIGNED'
                 ELSE "status"
               END,
               "updatedAt" = NOW()
           WHERE "assignedAgentId" = $2
             AND "status" NOT IN ('ORDER_SUBMITTED', 'NOT_INTERESTED', 'WRONG_NUMBER')`,
          [targetAgentId, id]
        );
      }

      const { assignedCount } = await distributeUnassignedLeads(tx);
      return {
        agent: { ...updated, isOnline: isAgentOnline(updated.lastSeenAt) },
        assignedUnassignedCount: assignedCount,
      };
    }
  );

  emitRealtimeEvent("agents", "updated");
  if (assignedUnassignedCount > 0 || parsed.data.reassignOpenLeadsTo !== undefined) {
    emitRealtimeEvent("leads", "distributed");
  }
  return NextResponse.json({ agent, assignedUnassignedCount });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(["ADMIN"]);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const existing = await queryOne<{
    id: string;
    role: string;
    assignedLeadsCount: number;
    submittedOrdersCount: number;
  }>(
    `SELECT u."id", u."role",
            (SELECT COUNT(*)::int FROM "Lead" l WHERE l."assignedAgentId" = u."id") AS "assignedLeadsCount",
            (SELECT COUNT(*)::int FROM "Order" o WHERE o."agentId" = u."id") AS "submittedOrdersCount"
     FROM "User" u
     WHERE u."id" = $1`,
    [id]
  );

  if (!existing) {
    return NextResponse.json({ error: "Team member not found" }, { status: 404 });
  }
  if (existing.role === "ADMIN") {
    return NextResponse.json(
      { error: "Admin accounts cannot be deleted." },
      { status: 403 }
    );
  }

  if (existing.assignedLeadsCount > 0 || existing.submittedOrdersCount > 0) {
    return NextResponse.json(
      {
        error:
          "Cannot delete an agent who already has assigned leads or submitted orders. Pause or Decline instead.",
      },
      { status: 400 }
    );
  }

  await query(`DELETE FROM "User" WHERE "id" = $1`, [id]);
  emitRealtimeEvent("agents", "deleted");
  return NextResponse.json({ ok: true });
}
