import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { distributeUnassignedLeads } from "@/lib/distribution";
import { query, queryOne, withTransaction } from "@/lib/db";

export async function POST(request: Request) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  if (auth.user.role === "ADMIN") {
    return NextResponse.json({ ok: true, role: auth.user.role });
  }

  const { searchParams } = new URL(request.url);
  let status = searchParams.get("status");
  if (!status) {
    try {
      const text = await request.text();
      if (text) {
        const parsed = JSON.parse(text) as { status?: string };
        if (parsed.status === "offline" || parsed.status === "online") {
          status = parsed.status;
        }
      }
    } catch {
      // Default to online heartbeat when body is absent/non-JSON
    }
  }

  const targetStatus = status === "offline" ? "offline" : "online";

  const existing = await queryOne<{
    id: string;
    isActive: boolean;
    pausedByManager: boolean;
    approvalStatus: string;
  }>(
    `SELECT "id", "isActive", "pausedByManager", "approvalStatus" FROM "User" WHERE "id" = $1`,
    [auth.user.userId]
  );

  if (!existing || existing.approvalStatus !== "APPROVED") {
    return NextResponse.json({ error: "Account not active" }, { status: 403 });
  }

  if (targetStatus === "offline") {
    await query(
      `UPDATE "User" SET "isActive" = false, "lastSeenAt" = NULL, "updatedAt" = NOW() WHERE "id" = $1`,
      [existing.id]
    );
    return NextResponse.json({
      ok: true,
      isOnline: false,
      isActive: false,
      pausedByManager: existing.pausedByManager,
    });
  }

  const now = new Date();

  if (auth.user.role !== "AGENT") {
    await query(
      `UPDATE "User" SET "lastSeenAt" = $1, "updatedAt" = $1 WHERE "id" = $2`,
      [now, existing.id]
    );
    return NextResponse.json({
      ok: true,
      isOnline: true,
      isActive: existing.isActive,
      pausedByManager: existing.pausedByManager,
    });
  }

  // If the Manager manually paused this agent, keep them paused while recording lastSeenAt
  if (existing.pausedByManager) {
    await query(
      existing.isActive
        ? `UPDATE "User" SET "lastSeenAt" = $1, "isActive" = false, "updatedAt" = $1 WHERE "id" = $2`
        : `UPDATE "User" SET "lastSeenAt" = $1, "updatedAt" = $1 WHERE "id" = $2`,
      [now, existing.id]
    );
    return NextResponse.json({
      ok: true,
      isOnline: true,
      isActive: false,
      pausedByManager: true,
    });
  }

  // Transitioning from offline/paused -> online/active: activate and distribute waiting leads
  if (!existing.isActive) {
    const { assignedCount } = await withTransaction(async (tx) => {
      await tx.query(
        `UPDATE "User" SET "isActive" = true, "lastSeenAt" = $1, "updatedAt" = $1 WHERE "id" = $2`,
        [now, existing.id]
      );
      return distributeUnassignedLeads(tx);
    });
    return NextResponse.json({
      ok: true,
      isOnline: true,
      isActive: true,
      pausedByManager: false,
      assignedUnassignedCount: assignedCount,
    });
  }

  // Already active & online: just refresh heartbeat timestamp
  await query(
    `UPDATE "User" SET "lastSeenAt" = $1, "updatedAt" = $1 WHERE "id" = $2`,
    [now, existing.id]
  );

  return NextResponse.json({
    ok: true,
    isOnline: true,
    isActive: true,
    pausedByManager: false,
  });
}
