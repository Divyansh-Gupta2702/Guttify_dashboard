import type { Prisma } from "@prisma/client";

/**
 * Picks the next active agent in cyclic round-robin order who has not exceeded
 * their `leadsAllowed` cap (null = unlimited) and assigns the lead within the
 * caller's database transaction.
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
      _count: { select: { assignedLeads: true } },
    },
  });

  const eligibleAgents = activeAgents.filter(
    (agent) =>
      agent.leadsAllowed === null ||
      agent.leadsAllowed === undefined ||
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
