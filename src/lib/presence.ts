import type { DbClient } from "./db";

export const HEARTBEAT_INTERVAL_MS = 20_000;
export const OFFLINE_TIMEOUT_MS = 60_000;

export function isAgentOnline(
  lastSeenAt: Date | string | null | undefined,
  now = Date.now()
): boolean {
  if (!lastSeenAt) return false;
  const ts =
    lastSeenAt instanceof Date
      ? lastSeenAt.getTime()
      : new Date(lastSeenAt).getTime();
  if (!Number.isFinite(ts)) return false;
  return now - ts <= OFFLINE_TIMEOUT_MS;
}

/**
 * Automatically pauses any active agent whose last presence heartbeat has
 * expired (or who has never checked in).
 */
export async function expireOfflineAgents(db: DbClient): Promise<number> {
  if (typeof db?.query !== "function") {
    return 0;
  }
  const cutoff = new Date(Date.now() - OFFLINE_TIMEOUT_MS);
  const result = await db.query(
    `UPDATE "User"
     SET "isActive" = false, "updatedAt" = NOW()
     WHERE "role" = 'AGENT'
       AND "isActive" = true
       AND ("lastSeenAt" IS NULL OR "lastSeenAt" < $1)`,
    [cutoff]
  );
  return result.rowCount ?? 0;
}
