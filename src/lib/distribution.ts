import type { Prisma } from "@prisma/client";

/**
 * Only leads that are not marked WRONG_NUMBER and do not have a DISPATCHED
 * order count toward an agent's active `leadsAllowed` capacity.
 */
export const ACTIVE_ASSIGNED_LEAD_WHERE = {
  status: { not: "WRONG_NUMBER" },
  OR: [
    { order: { is: null } },
    { order: { is: { status: { not: "DISPATCHED" } } } },
  ],
};

/**
 * Picks the next active, approved agent in cyclic round-robin order who has a
 * positive `leadsAllowed` limit set and has not reached that cap, then assigns
 * the lead within the caller's database transaction.
 */
export async function assignLeadRoundRobin(
  tx: Prisma.TransactionClient,
  leadId: string
): Promise<{ assignedAgentId: string | null; assignedAgentName: string | null }> {
  const activeAgents = await tx.user.findMany({
    where: { role: "AGENT", isActive: true, approvalStatus: "APPROVED" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      name: true,
      leadsAllowed: true,
      _count: {
        select: {
          assignedLeads: {
            where: ACTIVE_ASSIGNED_LEAD_WHERE,
          },
        },
      },
    },
  });

  const eligibleAgents = activeAgents.filter(
    (agent) =>
      typeof agent.leadsAllowed === "number" &&
      agent.leadsAllowed > 0 &&
      agent._count.assignedLeads < agent.leadsAllowed
  );

  if (eligibleAgents.length === 0) {
    return { assignedAgentId: null, assignedAgentName: null };
  }

  const state = await tx.distributionState.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1, lastAssignedUserId: null },
  });

  let nextIndex = 0;
  if (state.lastAssignedUserId) {
    // Find cursor position in the full active list so rotation stays fair even
    // when an agent hits capacity.
    const lastActiveIdx = activeAgents.findIndex(
      (agent) => agent.id === state.lastAssignedUserId
    );
    if (lastActiveIdx !== -1) {
      for (let offset = 1; offset <= activeAgents.length; offset++) {
        const candidate =
          activeAgents[(lastActiveIdx + offset) % activeAgents.length];
        const eligibleIdx = eligibleAgents.findIndex(
          (e) => e.id === candidate.id
        );
        if (eligibleIdx !== -1) {
          nextIndex = eligibleIdx;
          break;
        }
      }
    }
  }

  const chosenAgent = eligibleAgents[nextIndex];
  const now = new Date();

  await tx.lead.update({
    where: { id: leadId },
    data: {
      assignedAgentId: chosenAgent.id,
      assignedAt: now,
      status: "ASSIGNED",
    },
  });

  await tx.distributionState.update({
    where: { id: 1 },
    data: { lastAssignedUserId: chosenAgent.id },
  });

  return {
    assignedAgentId: chosenAgent.id,
    assignedAgentName: chosenAgent.name,
  };
}

/**
 * Distributes any remaining unassigned leads in chronological order across
 * eligible active agents until all unassigned leads are assigned or all
 * eligible agents reach their `leadsAllowed` limits.
 */
export async function distributeUnassignedLeads(
  tx: Prisma.TransactionClient
): Promise<{ assignedCount: number }> {
  const unassignedLeads = await tx.lead.findMany({
    where: { assignedAgentId: null },
    orderBy: [{ receivedAt: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { id: true },
  });

  let assignedCount = 0;
  for (const lead of unassignedLeads) {
    const result = await assignLeadRoundRobin(tx, lead.id);
    if (!result.assignedAgentId) {
      break;
    }
    assignedCount += 1;
  }

  return { assignedCount };
}

/**
 * Releases capacity when an agent completes an order (DISPATCHED) and
 * immediately assigns any waiting unassigned leads up to available limits.
 */
export async function handleOrderDispatched(
  tx: Prisma.TransactionClient
): Promise<{ assignedCount: number }> {
  return distributeUnassignedLeads(tx);
}
