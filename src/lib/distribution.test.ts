import { describe, expect, it } from "vitest";
import type { DbClient } from "./db";
import {
  assignLeadRoundRobin,
  distributeUnassignedLeads,
  handleOrderDispatched,
} from "./distribution";

function createMockTx(
  agents: Array<{
    id: string;
    name: string;
    isActive: boolean;
    leadsAllowed?: number | null;
    assignedCount?: number;
  }>,
  initialCursor: string | null = null,
  initialUnassignedLeadIds: string[] = []
) {
  let cursor = initialCursor;
  const counts = new Map<string, number>(
    agents.map((a) => [a.id, a.assignedCount ?? 0])
  );
  const unassigned = new Set(initialUnassignedLeadIds);
  const assignments: Array<{ leadId: string; agentId: string }> = [];

  const tx = {
    query: async (sql: string, params: unknown[] = []) => {
      if (sql.includes('FROM "User"')) {
        return {
          rows: agents
            .filter((a) => a.isActive)
            .map((a) => ({
              id: a.id,
              name: a.name,
              leadsAllowed: a.leadsAllowed ?? null,
              assignedLeadsCount: counts.get(a.id) ?? 0,
            })),
          rowCount: agents.filter((a) => a.isActive).length,
        };
      }
      if (sql.includes('SELECT "lastAssignedUserId" FROM "DistributionState"')) {
        return { rows: [{ lastAssignedUserId: cursor }], rowCount: 1 };
      }
      if (sql.includes('UPDATE "DistributionState"')) {
        cursor = params[0] as string;
        return { rows: [], rowCount: 1 };
      }
      if (sql.includes('SELECT "id" FROM "Lead"')) {
        return {
          rows: Array.from(unassigned).map((id) => ({ id })),
          rowCount: unassigned.size,
        };
      }
      if (sql.includes('UPDATE "Lead"')) {
        const agentId = params[0] as string;
        const leadId = params[2] as string;
        counts.set(agentId, (counts.get(agentId) ?? 0) + 1);
        unassigned.delete(leadId);
        assignments.push({ leadId, agentId });
        return { rows: [], rowCount: 1 };
      }
      return { rows: [], rowCount: 0 };
    },
  } as unknown as DbClient;

  return { tx, assignments };
}

describe("assignLeadRoundRobin", () => {
  it("rotates cyclically across active agents with limits and skips inactive ones", async () => {
    const { tx, assignments } = createMockTx([
      { id: "a1", name: "Agent 1", isActive: true, leadsAllowed: 5 },
      { id: "a2", name: "Agent 2", isActive: false, leadsAllowed: 5 },
      { id: "a3", name: "Agent 3", isActive: true, leadsAllowed: 5 },
      { id: "a4", name: "Agent 4", isActive: true, leadsAllowed: 5 },
    ]);

    const r1 = await assignLeadRoundRobin(tx, "lead-1");
    const r2 = await assignLeadRoundRobin(tx, "lead-2");
    const r3 = await assignLeadRoundRobin(tx, "lead-3");
    const r4 = await assignLeadRoundRobin(tx, "lead-4");

    expect(r1.assignedAgentId).toBe("a1");
    expect(r2.assignedAgentId).toBe("a3");
    expect(r3.assignedAgentId).toBe("a4");
    expect(r4.assignedAgentId).toBe("a1");
    expect(assignments).toHaveLength(4);
  });

  it("does not assign leads to agents without a positive leadsAllowed limit", async () => {
    const { tx, assignments } = createMockTx([
      { id: "a1", name: "No Limit", isActive: true, leadsAllowed: null },
      { id: "a2", name: "Zero Limit", isActive: true, leadsAllowed: 0 },
    ]);

    const res = await assignLeadRoundRobin(tx, "lead-1");
    expect(res).toEqual({ assignedAgentId: null, assignedAgentName: null });
    expect(assignments).toHaveLength(0);
  });

  it("skips agents who reached their leadsAllowed limit and leaves unassigned when all are full", async () => {
    const { tx } = createMockTx([
      { id: "a1", name: "Agent 1", isActive: true, leadsAllowed: 1 },
      { id: "a2", name: "Agent 2", isActive: true, leadsAllowed: 2 },
    ]);

    const r1 = await assignLeadRoundRobin(tx, "lead-1"); // a1 (1/1)
    const r2 = await assignLeadRoundRobin(tx, "lead-2"); // a2 (1/2)
    const r3 = await assignLeadRoundRobin(tx, "lead-3"); // a1 full -> a2 (2/2)
    const r4 = await assignLeadRoundRobin(tx, "lead-4"); // both full -> null

    expect(r1.assignedAgentId).toBe("a1");
    expect(r2.assignedAgentId).toBe("a2");
    expect(r3.assignedAgentId).toBe("a2");
    expect(r4).toEqual({ assignedAgentId: null, assignedAgentName: null });
  });

  it("returns null assignment when no active agents exist", async () => {
    const { tx, assignments } = createMockTx([
      { id: "a1", name: "Agent 1", isActive: false, leadsAllowed: 5 },
    ]);

    const res = await assignLeadRoundRobin(tx, "lead-1");
    expect(res).toEqual({ assignedAgentId: null, assignedAgentName: null });
    expect(assignments).toHaveLength(0);
  });
});

describe("distributeUnassignedLeads", () => {
  it("assigns remaining unassigned leads up to eligible agents' limits", async () => {
    const { tx, assignments } = createMockTx(
      [
        { id: "a1", name: "Agent 1", isActive: true, leadsAllowed: 2, assignedCount: 2 },
        { id: "a2", name: "Agent 2", isActive: true, leadsAllowed: 2, assignedCount: 0 },
        { id: "a3", name: "Agent 3", isActive: true, leadsAllowed: null, assignedCount: 0 },
      ],
      "a1",
      ["u1", "u2", "u3"]
    );

    const result = await distributeUnassignedLeads(tx);
    expect(result.assignedCount).toBe(2);
    expect(assignments).toEqual([
      { leadId: "u1", agentId: "a2" },
      { leadId: "u2", agentId: "a2" },
    ]);
  });

  it("assigns waiting leads when handleOrderDispatched frees capacity", async () => {
    const { tx, assignments } = createMockTx(
      [
        // Agent had limit 2, 2 assigned, 1 order dispatched -> 1 active lead remaining
        { id: "a1", name: "Agent 1", isActive: true, leadsAllowed: 2, assignedCount: 1 },
      ],
      "a1",
      ["u1", "u2"]
    );

    const result = await handleOrderDispatched(tx);
    expect(result.assignedCount).toBe(1);
    expect(assignments).toEqual([{ leadId: "u1", agentId: "a1" }]);
  });
});
