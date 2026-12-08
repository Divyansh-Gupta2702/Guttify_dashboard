import { prisma } from "./prisma";

export interface AgentPerformanceMetric {
  agentId: string;
  agentName: string;
  email: string;
  isActive: boolean;
  leadsAllowed: number | null;
  leadsDistributed: number;
  activeLeadsCount: number;
  leadsContacted: number;
  ordersSubmitted: number;
  ordersConfirmed: number;
  ordersDispatched: number;
  conversionRate: number;
  dispatchedRevenue: number;
  dailyInTransitAmount: number;
  dailyTargetAmount: number;
  dailyTargetHit: boolean;
}

export interface DashboardAnalytics {
  summary: {
    totalLeadsCame: number;
    totalLeadsDistributed: number;
    unassignedLeads: number;
    ordersPendingConfirmation: number;
    ordersConfirmed: number;
    ordersDispatched: number;
    ordersCancelled: number;
    overallConversionRate: number;
    dispatchedRevenue: number;
    dailyInTransitAmount: number;
  };
  agentMetrics: AgentPerformanceMetric[];
  statusBreakdown: Array<{ status: string; count: number }>;
  dailyTrend: Array<{
    date: string;
    leadsCame: number;
    leadsDistributed: number;
    ordersDispatched: number;
  }>;
  recentSyncLogs: Array<{
    id: string;
    triggeredBy: string;
    messagesScanned: number;
    leadsCreated: number;
    duplicatesSkipped: number;
    errors: string | null;
    createdAt: string;
  }>;
}

export interface AnalyticsFilter {
  from?: Date;
  to?: Date;
}

function roundPct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Number(((numerator / denominator) * 100).toFixed(1));
}

export async function getDashboardAnalytics(
  filter: AnalyticsFilter = {}
): Promise<DashboardAnalytics> {
  const leadDateWhere =
    filter.from || filter.to
      ? {
          receivedAt: {
            ...(filter.from ? { gte: filter.from } : {}),
            ...(filter.to ? { lte: filter.to } : {}),
          },
        }
      : {};

  const orderDateWhere =
    filter.from || filter.to
      ? {
          createdAt: {
            ...(filter.from ? { gte: filter.from } : {}),
            ...(filter.to ? { lte: filter.to } : {}),
          },
        }
      : {};

  const now = new Date();
  const startOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate()
  );
  const endOfToday = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    23,
    59,
    59,
    999
  );

  const [leads, orders, todayDispatchedOrders, agents, recentSyncLogs] =
    await Promise.all([
      prisma.lead.findMany({
        where: leadDateWhere,
        select: {
          id: true,
          status: true,
          assignedAgentId: true,
          receivedAt: true,
        },
      }),
      prisma.order.findMany({
        where: orderDateWhere,
        select: {
          id: true,
          agentId: true,
          status: true,
          totalAmount: true,
          dispatchedAt: true,
          createdAt: true,
        },
      }),
      // Always compute each agent's daily in-transit (dispatched today) value
      // regardless of the dashboard's top date filter.
      prisma.order.findMany({
        where: {
          status: "DISPATCHED",
          OR: [
            { dispatchedAt: { gte: startOfToday, lte: endOfToday } },
            {
              dispatchedAt: null,
              createdAt: { gte: startOfToday, lte: endOfToday },
            },
          ],
        },
        select: {
          id: true,
          agentId: true,
          totalAmount: true,
        },
      }),
      prisma.user.findMany({
        where: { role: "AGENT", approvalStatus: "APPROVED" },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          email: true,
          registeredIp: true,
          isActive: true,
          leadsAllowed: true,
          dailyTargetAmount: true,
        },
      }),
      prisma.syncLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 6,
      }),
    ]);

  const totalLeadsCame = leads.length;
  const totalLeadsDistributed = leads.filter(
    (l) => l.assignedAgentId !== null && l.status !== "WRONG_NUMBER"
  ).length;
  const unassignedLeads = leads.filter(
    (l) => l.assignedAgentId === null && l.status !== "WRONG_NUMBER"
  ).length;

  const ordersPendingConfirmation = orders.filter(
    (o) => o.status === "PENDING_CONFIRMATION"
  ).length;
  const ordersConfirmed = orders.filter((o) => o.status === "CONFIRMED").length;
  const dispatchedOrders = orders.filter((o) => o.status === "DISPATCHED");
  const ordersDispatched = dispatchedOrders.length;
  const ordersCancelled = orders.filter((o) => o.status === "CANCELLED").length;
  const dispatchedRevenue = dispatchedOrders.reduce(
    (sum, o) => sum + o.totalAmount,
    0
  );
  const dailyInTransitAmountTotal = todayDispatchedOrders.reduce(
    (sum, o) => sum + o.totalAmount,
    0
  );

  const overallConversionRate = roundPct(
    ordersDispatched,
    totalLeadsDistributed
  );

  // Status breakdown
  const statusMap = new Map<string, number>();
  for (const lead of leads) {
    statusMap.set(lead.status, (statusMap.get(lead.status) ?? 0) + 1);
  }
  const statusBreakdown = Array.from(statusMap.entries()).map(
    ([status, count]) => ({ status, count })
  );

  // Per-agent metrics (WRONG_NUMBER leads are subtracted from distributed leads & conversion rate)
  const agentMetrics: AgentPerformanceMetric[] = agents.map((agent) => {
    const agentLeads = leads.filter(
      (l) => l.assignedAgentId === agent.id && l.status !== "WRONG_NUMBER"
    );
    const agentOrders = orders.filter((o) => o.agentId === agent.id);
    const leadsDistributed = agentLeads.length;
    const leadsContacted = agentLeads.filter(
      (l) => !["NEW", "ASSIGNED"].includes(l.status)
    ).length;
    const ordersSubmitted = agentOrders.length;
    const confirmedCount = agentOrders.filter(
      (o) => o.status === "CONFIRMED" || o.status === "DISPATCHED"
    ).length;
    const agentDispatched = agentOrders.filter(
      (o) => o.status === "DISPATCHED"
    );
    const agentDispatchedCount = agentDispatched.length;
    const activeLeadsCount = Math.max(0, leadsDistributed - agentDispatchedCount);
    const agentRevenue = agentDispatched.reduce(
      (sum, o) => sum + o.totalAmount,
      0
    );

    const agentDailyInTransit = todayDispatchedOrders
      .filter((o) => o.agentId === agent.id)
      .reduce((sum, o) => sum + o.totalAmount, 0);
    const dailyTargetAmount = agent.dailyTargetAmount ?? 5000;
    const dailyTargetHit =
      dailyTargetAmount > 0 && agentDailyInTransit >= dailyTargetAmount;

    return {
      agentId: agent.id,
      agentName: agent.name,
      email:
        agent.email ??
        (agent.registeredIp ? `IP: ${agent.registeredIp}` : "Agent"),
      isActive: agent.isActive,
      leadsAllowed: agent.leadsAllowed ?? null,
      leadsDistributed,
      activeLeadsCount,
      leadsContacted,
      ordersSubmitted,
      ordersConfirmed: confirmedCount,
      ordersDispatched: agentDispatchedCount,
      conversionRate: roundPct(agentDispatchedCount, leadsDistributed),
      dispatchedRevenue: agentRevenue,
      dailyInTransitAmount: agentDailyInTransit,
      dailyTargetAmount,
      dailyTargetHit,
    };
  });

  // Daily trend (last 7 days up to `to` or today)
  const anchor = filter.to ? new Date(filter.to) : new Date();
  const dailyTrendMap = new Map<
    string,
    {
      date: string;
      leadsCame: number;
      leadsDistributed: number;
      ordersDispatched: number;
    }
  >();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(anchor);
    d.setDate(d.getDate() - i);
    const key = d.toISOString().slice(0, 10);
    dailyTrendMap.set(key, {
      date: key,
      leadsCame: 0,
      leadsDistributed: 0,
      ordersDispatched: 0,
    });
  }

  for (const lead of leads) {
    const key = lead.receivedAt.toISOString().slice(0, 10);
    const bucket = dailyTrendMap.get(key);
    if (bucket) {
      bucket.leadsCame += 1;
      if (lead.assignedAgentId && lead.status !== "WRONG_NUMBER") {
        bucket.leadsDistributed += 1;
      }
    }
  }

  for (const order of dispatchedOrders) {
    const dt = order.dispatchedAt ?? order.createdAt;
    const key = dt.toISOString().slice(0, 10);
    const bucket = dailyTrendMap.get(key);
    if (bucket) {
      bucket.ordersDispatched += 1;
    }
  }

  return {
    summary: {
      totalLeadsCame,
      totalLeadsDistributed,
      unassignedLeads,
      ordersPendingConfirmation,
      ordersConfirmed,
      ordersDispatched,
      ordersCancelled,
      overallConversionRate,
      dispatchedRevenue,
      dailyInTransitAmount: dailyInTransitAmountTotal,
    },
    agentMetrics,
    statusBreakdown,
    dailyTrend: Array.from(dailyTrendMap.values()),
    recentSyncLogs: recentSyncLogs.map((log) => ({
      ...log,
      createdAt: log.createdAt.toISOString(),
    })),
  };
}
