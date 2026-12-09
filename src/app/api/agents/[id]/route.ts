import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, requireSession } from "@/lib/auth";
import { distributeUnassignedLeads } from "@/lib/distribution";
import { parseJsonBody } from "@/lib/http";
import { isAgentOnline } from "@/lib/presence";
import { query, queryOne, withTransaction } from "@/lib/db";

const patchAgentSchema = z.object({
  isActive: z.boolean().optional(),
  name: z.string().trim().min(2).max(100).optional(),
  approvalStatus: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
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
    (parsed.data.name !== undefined ||
      parsed.data.approvalStatus !== undefined ||
      parsed.data.leadsAllowed !== undefined ||
      parsed.data.dailyTargetAmount !== undefined ||
      parsed.data.monthlyTargetAmount !== undefined ||
      parsed.data.password !== undefined ||
      parsed.data.passwordResetAction !== undefined)
  ) {
    return NextResponse.json(
      { error: "Team Leads can only pause or resume agents." },
      { status: 403 }
    );
  }

  const existing = await queryOne<{
    id: string;
    role: string;
    lastSeenAt: Date | null;
    pendingPasswordHash: string | null;
  }>(
    `SELECT "id", "role", "lastSeenAt", "pendingPasswordHash" FROM "User" WHERE "id" = $1`,
    [id]
  );
  if (!existing || existing.role !== "AGENT") {
    return NextResponse.json({ error: "Agent not found" }, { status: 404 });
  }

  const onlineNow = isAgentOnline(existing.lastSeenAt);
  const nextData: Record<string, unknown> = {};
  let revokeSessions = false;

  if (parsed.data.name) {
    nextData.name = parsed.data.name.trim();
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
    if (parsed.data.approvalStatus === "REJECTED") {
      nextData.isActive = false;
      nextData.pausedByManager = true;
      revokeSessions = true;
    }
  }
  if (parsed.data.isActive !== undefined) {
    if (parsed.data.isActive === false) {
      // Manager explicitly paused the agent; only Manager can allow them back
      nextData.isActive = false;
      nextData.pausedByManager = true;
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

      const { assignedCount } = await distributeUnassignedLeads(tx);
      return {
        agent: { ...updated, isOnline: isAgentOnline(updated.lastSeenAt) },
        assignedUnassignedCount: assignedCount,
      };
    }
  );

  return NextResponse.json({ agent, assignedUnassignedCount });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(["ADMIN", "TEAM_LEAD"]);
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

  if (!existing || existing.role !== "AGENT") {
    return NextResponse.json({ error: "Agent not found" }, { status: 404 });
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
  return NextResponse.json({ ok: true });
}
