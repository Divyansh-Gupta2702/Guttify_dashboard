import type { DbClient } from "./db";
import { expireOfflineAgents } from "./presence";

interface ActiveAgentRow {
  id: string;
  name: string;
  leadsAllowed: number | null;
  assignedLeadsCount: number;
}

async function getActiveAgentsWithCounts(db: DbClient): Promise<ActiveAgentRow[]> {
  await db.query(
    `SELECT "id" FROM "User"
     WHERE "role" = 'AGENT'
       AND "isActive" = true
       AND "pausedByManager" = false
       AND "approvalStatus" = 'APPROVED'
     FOR UPDATE`
  );
  const result = await db.query<ActiveAgentRow>(
    `SELECT u."id", u."name", u."leadsAllowed",
       COUNT(l."id") FILTER (
         WHERE l."status" <> 'WRONG_NUMBER'
           AND (o."id" IS NULL OR o."status" <> 'DISPATCHED')
       )::int AS "assignedLeadsCount"
     FROM "User" u
     LEFT JOIN "Lead" l ON l."assignedAgentId" = u."id"
     LEFT JOIN LATERAL (
       SELECT "id", "status" FROM "Order" WHERE "leadId" = l."id"
       ORDER BY "createdAt" DESC LIMIT 1
     ) o ON true
     WHERE u."role" = 'AGENT'
       AND u."isActive" = true
       AND u."pausedByManager" = false
       AND u."approvalStatus" = 'APPROVED'
     GROUP BY u."id", u."name", u."leadsAllowed", u."createdAt"
     ORDER BY u."createdAt" ASC, u."id" ASC`
  );
  return result.rows;
}

async function getDistributionCursor(db: DbClient): Promise<string | null> {
  await db.query(
    `INSERT INTO "DistributionState" ("id", "lastAssignedUserId", "updatedAt")
     VALUES (1, NULL, NOW())
     ON CONFLICT ("id") DO NOTHING`
  );
  const res = await db.query<{ lastAssignedUserId: string | null }>(
    `SELECT "lastAssignedUserId" FROM "DistributionState" WHERE "id" = 1`
  );
  return res.rows[0]?.lastAssignedUserId ?? null;
}

function findNextEligibleIndex(
  activeAgents: Array<{ id: string }>,
  eligibleAgents: Array<{ id: string }>,
  lastAssignedUserId: string | null
): number {
  if (eligibleAgents.length === 0) return -1;
  if (!lastAssignedUserId) return 0;

  const lastActiveIdx = activeAgents.findIndex(
    (agent) => agent.id === lastAssignedUserId
  );
  if (lastActiveIdx === -1) return 0;

  const eligibleIndexById = new Map<string, number>(
    eligibleAgents.map((e, idx) => [e.id, idx])
  );

  for (let offset = 1; offset <= activeAgents.length; offset++) {
    const candidate =
      activeAgents[(lastActiveIdx + offset) % activeAgents.length];
    const eligibleIdx = eligibleIndexById.get(candidate.id);
    if (eligibleIdx !== undefined) {
      return eligibleIdx;
    }
  }
  return 0;
}

/**
 * Picks the next active, approved agent in cyclic round-robin order who has a
 * positive `leadsAllowed` limit set and has not reached that cap, then assigns
 * the lead within the caller's database transaction.
 */
export async function assignLeadRoundRobin(
  tx: DbClient,
  leadId: string
): Promise<{ assignedAgentId: string | null; assignedAgentName: string | null }> {
  await expireOfflineAgents(tx);

  const activeAgents = await getActiveAgentsWithCounts(tx);

  const eligibleAgents = activeAgents.filter(
    (agent) =>
      typeof agent.leadsAllowed === "number" &&
      agent.leadsAllowed > 0 &&
      agent.assignedLeadsCount < agent.leadsAllowed
  );

  if (eligibleAgents.length === 0) {
    return { assignedAgentId: null, assignedAgentName: null };
  }

  const lastAssignedUserId = await getDistributionCursor(tx);
  const nextIndex = findNextEligibleIndex(
    activeAgents,
    eligibleAgents,
    lastAssignedUserId
  );
  const chosenAgent = eligibleAgents[nextIndex];
  const now = new Date();

  await tx.query(
    `UPDATE "Lead"
     SET "assignedAgentId" = $1, "assignedAt" = $2, "status" = 'ASSIGNED', "updatedAt" = $2
     WHERE "id" = $3`,
    [chosenAgent.id, now, leadId]
  );

  await tx.query(
    `UPDATE "DistributionState"
     SET "lastAssignedUserId" = $1, "updatedAt" = $2
     WHERE "id" = 1`,
    [chosenAgent.id, now]
  );

  return {
    assignedAgentId: chosenAgent.id,
    assignedAgentName: chosenAgent.name,
  };
}

/**
 * Distributes any remaining unassigned leads (excluding WRONG_NUMBER) in
 * chronological order across eligible active agents in a single pass.
 */
export async function distributeUnassignedLeads(
  tx: DbClient
): Promise<{ assignedCount: number }> {
  await expireOfflineAgents(tx);

  const unassignedRes = await tx.query<{ id: string }>(
    `SELECT "id" FROM "Lead"
     WHERE "assignedAgentId" IS NULL AND "status" <> 'WRONG_NUMBER'
     ORDER BY "receivedAt" ASC, "createdAt" ASC, "id" ASC`
  );
  const unassignedLeads = unassignedRes.rows;

  if (unassignedLeads.length === 0) {
    return { assignedCount: 0 };
  }

  const activeAgents = await getActiveAgentsWithCounts(tx);

  const remainingSlots = new Map<string, number>();
  for (const agent of activeAgents) {
    if (typeof agent.leadsAllowed === "number" && agent.leadsAllowed > 0) {
      const rem = Math.max(0, agent.leadsAllowed - agent.assignedLeadsCount);
      if (rem > 0) {
        remainingSlots.set(agent.id, rem);
      }
    }
  }

  if (remainingSlots.size === 0) {
    return { assignedCount: 0 };
  }

  let cursor = await getDistributionCursor(tx);
  let assignedCount = 0;
  const now = new Date();

  for (const lead of unassignedLeads) {
    const eligibleAgents = activeAgents.filter(
      (a) => (remainingSlots.get(a.id) ?? 0) > 0
    );
    if (eligibleAgents.length === 0) break;

    const nextIndex = findNextEligibleIndex(activeAgents, eligibleAgents, cursor);
    const chosen = eligibleAgents[nextIndex];

    await tx.query(
      `UPDATE "Lead"
       SET "assignedAgentId" = $1, "assignedAt" = $2, "status" = 'ASSIGNED', "updatedAt" = $2
       WHERE "id" = $3`,
      [chosen.id, now, lead.id]
    );

    remainingSlots.set(chosen.id, (remainingSlots.get(chosen.id) ?? 1) - 1);
    cursor = chosen.id;
    assignedCount += 1;
  }

  if (assignedCount > 0 && cursor) {
    await tx.query(
      `UPDATE "DistributionState"
       SET "lastAssignedUserId" = $1, "updatedAt" = $2
       WHERE "id" = 1`,
      [cursor, now]
    );
  }

  return { assignedCount };
}

/**
 * Releases capacity when an agent completes an order (DISPATCHED) and
 * immediately assigns any waiting unassigned leads up to available limits.
 */
export async function handleOrderDispatched(
  tx: DbClient
): Promise<{ assignedCount: number }> {
  return distributeUnassignedLeads(tx);
}
