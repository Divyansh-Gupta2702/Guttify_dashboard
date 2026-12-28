import { describe, expect, it, vi } from "vitest";

const { mockQuery } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
}));

vi.mock("./db", () => ({
  pool: { query: vi.fn().mockResolvedValue({ rowCount: 0 }) },
  query: mockQuery,
}));

import { getDashboardAnalytics } from "./analytics";

describe("getDashboardAnalytics", () => {
  it("computes conversion rate, leads allowed, daily in-transit amount, and daily target checkmark", async () => {
    const now = new Date("2026-12-07T10:00:00Z");

    mockQuery
      .mockResolvedValueOnce({
        rows: [
          { id: "l1", status: "ORDER_SUBMITTED", assignedAgentId: "ag1", receivedAt: now, orderStatus: "DISPATCHED" },
          { id: "l2", status: "ORDER_SUBMITTED", assignedAgentId: "ag1", receivedAt: now, orderStatus: null },
          { id: "l3", status: "CONTACTED", assignedAgentId: "ag1", receivedAt: now, orderStatus: null },
          { id: "l3b", status: "WRONG_NUMBER", assignedAgentId: "ag1", receivedAt: now, orderStatus: null },
          { id: "l4", status: "ORDER_SUBMITTED", assignedAgentId: "ag2", receivedAt: now, orderStatus: "DISPATCHED" },
          { id: "l5", status: "ASSIGNED", assignedAgentId: "ag2", receivedAt: now, orderStatus: null },
          { id: "l6", status: "NEW", assignedAgentId: null, receivedAt: now, orderStatus: null },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          { agentId: "ag1", activeLeadsCount: 2 },
          { agentId: "ag2", activeLeadsCount: 1 },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "o1",
            agentId: "ag1",
            status: "DISPATCHED",
            totalAmount: 1500,
            dispatchedAt: now,
            createdAt: now,
          },
          {
            id: "o2",
            agentId: "ag1",
            status: "CONFIRMED",
            totalAmount: 2000,
            dispatchedAt: null,
            createdAt: now,
          },
          {
            id: "o3",
            agentId: "ag2",
            status: "DISPATCHED",
            totalAmount: 3000,
            dispatchedAt: now,
            createdAt: now,
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          { id: "o1", agentId: "ag1", totalAmount: 1500 },
          { id: "o3", agentId: "ag2", totalAmount: 3000 },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          { id: "o1", agentId: "ag1", totalAmount: 1500 },
          { id: "o3", agentId: "ag2", totalAmount: 3000 },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          { id: "o1", agentId: "ag1", totalAmount: 1500 },
          { id: "o3", agentId: "ag2", totalAmount: 3000 },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: "ag1",
            name: "Riya",
            email: "riya@example.com",
            registeredIp: null,
            isActive: true,
            leadsAllowed: 10,
            dailyTargetAmount: 2000,
          },
          {
            id: "ag2",
            name: "Arjun",
            email: "arjun@example.com",
            registeredIp: null,
            isActive: true,
            leadsAllowed: null,
            dailyTargetAmount: 3000,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({
        rows: [
          { status: "ORDER_SUBMITTED", assignedAgentId: "ag1", receivedAt: new Date() },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          { status: "DISPATCHED", shipmentStatus: "IN_TRANSIT", dispatchedAt: new Date(), createdAt: new Date() },
        ],
      });

    const result = await getDashboardAnalytics();

    expect(result.summary.totalLeadsCame).toBe(7);
    expect(result.summary.totalLeadsDistributed).toBe(5); // l3b (WRONG_NUMBER) excluded
    expect(result.summary.unassignedLeads).toBe(1);
    expect(result.summary.wrongNumberLeads).toBe(1);
    expect(result.summary.ordersDispatched).toBe(2);
    expect(result.summary.ordersConfirmed).toBe(1);
    expect(result.summary.overallConversionRate).toBe(40); // 2 / 5 = 40%
    expect(result.summary.dispatchedRevenue).toBe(4500);
    expect(result.summary.dailyInTransitAmount).toBe(4500);

    const riya = result.agentMetrics.find((a) => a.agentId === "ag1");
    expect(riya).toMatchObject({
      leadsAllowed: 10,
      leadsDistributed: 3,
      activeLeadsCount: 2,
      ordersDispatched: 1,
      conversionRate: 33.3,
      dailyInTransitAmount: 1500,
      dailyTargetAmount: 2000,
      dailyTargetHit: false,
    });

    const arjun = result.agentMetrics.find((a) => a.agentId === "ag2");
    expect(arjun).toMatchObject({
      leadsAllowed: null,
      leadsDistributed: 2,
      activeLeadsCount: 1,
      ordersDispatched: 1,
      conversionRate: 50,
      dailyInTransitAmount: 3000,
      dailyTargetAmount: 3000,
      dailyTargetHit: true,
    });
  });

  it("keeps activeLeadsCount independent of the date filter", async () => {
    mockQuery.mockReset();
    const from = new Date("2026-12-28T00:00:00Z");
    const to = new Date("2026-12-28T23:59:59Z");

    mockQuery
      // 1. Filtered leadsRes (e.g. only 1 lead received today)
      .mockResolvedValueOnce({
        rows: [
          { id: "l-today", status: "ASSIGNED", assignedAgentId: "ag1", receivedAt: from, orderStatus: null },
        ],
      })
      // 2. Unfiltered activeLeadsRes (e.g. 6 active leads currently assigned overall)
      .mockResolvedValueOnce({
        rows: [
          { agentId: "ag1", activeLeadsCount: 6 },
        ],
      })
      // 3-5. ordersRes, todayDispatchedRes, weekDispatchedRes
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      // 6. monthDispatchedRes
      .mockResolvedValueOnce({ rows: [] })
      // 7. agentsRes
      .mockResolvedValueOnce({
        rows: [
          {
            id: "ag1",
            name: "Riya",
            email: "riya@example.com",
            registeredIp: null,
            isActive: true,
            leadsAllowed: 10,
            dailyTargetAmount: 2000,
          },
        ],
      })
      // 8-10. syncLogsRes, trendLeadsRes, trendOrdersRes
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const result = await getDashboardAnalytics({ from, to });

    // Verify the activeLeadsRes query (2nd call) has no date filter
    const activeLeadsCall = mockQuery.mock.calls[1];
    expect(activeLeadsCall[0]).not.toContain("receivedAt");
    expect(activeLeadsCall[1]).toBeUndefined();

    const riya = result.agentMetrics.find((a) => a.agentId === "ag1");
    expect(riya?.leadsDistributed).toBe(1);
    expect(riya?.activeLeadsCount).toBe(6);
  });
});
