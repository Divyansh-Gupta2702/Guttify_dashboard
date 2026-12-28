import { pool, query } from "./db";
import { expireOfflineAgents, isAgentOnline } from "./presence";

export interface AgentPerformanceMetric {
  agentId: string;
  agentName: string;
  email: string;
  isActive: boolean;
  pausedByManager?: boolean;
  isOnline?: boolean;
  leadsAllowed: number | null;
  leadsDistributed: number;
  activeLeadsCount: number;
  leadsContacted: number;
  ordersSubmitted: number;
  ordersConfirmed: number;
  ordersDispatched: number;
  ordersDelivered: number;
  ordersRto: number;
  deliveryRate: number;
  conversionRate: number;
  dispatchedRevenue: number;
  dailyInTransitAmount: number;
  dailyTargetAmount: number;
  dailyTargetHit: boolean;
  weeklyInTransitAmount: number;
  monthlyInTransitAmount: number;
  monthlyTargetAmount: number;
  monthlyTargetHit: boolean;
}

export interface DashboardAnalytics {
  summary: {
    totalLeadsCame: number;
    totalLeadsDistributed: number;
    unassignedLeads: number;
    wrongNumberLeads: number;
    ordersPendingConfirmation: number;
    ordersConfirmed: number;
    ordersDispatched: number;
    ordersCancelled: number;
    overallConversionRate: number;
    dispatchedRevenue: number;
    dailyInTransitAmount: number;
    shipmentsInTransit: number;
    inTransitRevenue: number;
    shipmentsDelivered: number;
    deliveredRevenue: number;
    shipmentsRto: number;
    rtoRevenue: number;
    rtoRate: number;
    stuckInTransitCount: number;
  };
  agentMetrics: AgentPerformanceMetric[];
  statusBreakdown: Array<{ status: string; count: number }>;
  dailyTrend: Array<{
    date: string;
    leadsCame: number;
    leadsDistributed: number;
    ordersDispatched: number;
    ordersDelivered: number;
    ordersRto: number;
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

function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export async function getDashboardAnalytics(
  filter: AnalyticsFilter = {}
): Promise<DashboardAnalytics> {
  await expireOfflineAgents(pool);

  const leadConditions: string[] = [];
  const leadParams: unknown[] = [];
  if (filter.from) {
    leadParams.push(filter.from);
    leadConditions.push(`l."receivedAt" >= $${leadParams.length}`);
  }
  if (filter.to) {
    leadParams.push(filter.to);
    leadConditions.push(`l."receivedAt" <= $${leadParams.length}`);
  }
  const leadWhereSql =
    leadConditions.length > 0 ? `WHERE ${leadConditions.join(" AND ")}` : "";

  const orderConditions: string[] = [];
  const orderParams: unknown[] = [];
  if (filter.from) {
    orderParams.push(filter.from);
    orderConditions.push(`"createdAt" >= $${orderParams.length}`);
  }
  if (filter.to) {
    orderParams.push(filter.to);
    orderConditions.push(`"createdAt" <= $${orderParams.length}`);
  }
  const orderWhereSql =
    orderConditions.length > 0 ? `WHERE ${orderConditions.join(" AND ")}` : "";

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
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const endOfMonth = new Date(
    now.getFullYear(),
    now.getMonth() + 1,
    0,
    23,
    59,
    59,
    999
  );
  const dayOfWeek = now.getDay();
  const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
  const startOfWeek = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - diffToMonday
  );
  const endOfWeek = new Date(
    startOfWeek.getFullYear(),
    startOfWeek.getMonth(),
    startOfWeek.getDate() + 6,
    23,
    59,
    59,
    999
  );
  const startOfSevenDays = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - 6
  );

  const [leadsRes, activeLeadsRes, ordersRes, todayDispatchedRes, weekDispatchedRes, monthDispatchedRes, agentsRes, syncLogsRes, trendLeadsRes, trendOrdersRes] =
    await Promise.all([
      query<{
        id: string;
        status: string;
        assignedAgentId: string | null;
        receivedAt: Date;
        orderStatus: string | null;
      }>(
        `SELECT l."id", l."status", l."assignedAgentId", l."receivedAt", o."status" AS "orderStatus"
         FROM "Lead" l
         LEFT JOIN LATERAL (
           SELECT "status" FROM "Order" WHERE "leadId" = l."id"
           ORDER BY "createdAt" DESC LIMIT 1
         ) o ON true
         ${leadWhereSql}`,
        leadParams
      ),
      // Always compute each agent's current active leads distributed (excluding WRONG_NUMBER
      // and DISPATCHED orders) independently of the selected dashboard time period.
      query<{
        agentId: string;
        activeLeadsCount: number;
      }>(
        `SELECT l."assignedAgentId" AS "agentId", COUNT(*)::int AS "activeLeadsCount"
         FROM "Lead" l
         LEFT JOIN LATERAL (
           SELECT "status" FROM "Order" WHERE "leadId" = l."id"
           ORDER BY "createdAt" DESC LIMIT 1
         ) o ON true
         WHERE l."assignedAgentId" IS NOT NULL
           AND l."status" <> 'WRONG_NUMBER'
           AND (o."status" IS NULL OR o."status" <> 'DISPATCHED')
         GROUP BY l."assignedAgentId"`
      ),
      query<{
        id: string;
        agentId: string;
        status: string;
        shipmentStatus: string | null;
        totalAmount: number;
        dispatchedAt: Date | null;
        createdAt: Date;
      }>(
        `SELECT "id", "agentId", "status", "shipmentStatus", "totalAmount", "dispatchedAt", "createdAt"
         FROM "Order"
         ${orderWhereSql}`,
        orderParams
      ),
      // Always compute each agent's daily in-transit (dispatched today) value
      // regardless of the dashboard's top date filter.
      query<{
        id: string;
        agentId: string;
        totalAmount: number;
      }>(
        `SELECT "id", "agentId", "totalAmount"
         FROM "Order"
         WHERE "status" = 'DISPATCHED'
           AND (
             ("dispatchedAt" >= $1 AND "dispatchedAt" <= $2)
             OR ("dispatchedAt" IS NULL AND "createdAt" >= $1 AND "createdAt" <= $2)
           )`,
        [startOfToday, endOfToday]
      ),
      query<{
        id: string;
        agentId: string;
        totalAmount: number;
      }>(
        `SELECT "id", "agentId", "totalAmount"
         FROM "Order"
         WHERE "status" = 'DISPATCHED'
           AND (
             ("dispatchedAt" >= $1 AND "dispatchedAt" <= $2)
             OR ("dispatchedAt" IS NULL AND "createdAt" >= $1 AND "createdAt" <= $2)
           )`,
        [startOfWeek, endOfWeek]
      ),
      query<{
        id: string;
        agentId: string;
        totalAmount: number;
      }>(
        `SELECT "id", "agentId", "totalAmount"
         FROM "Order"
         WHERE "status" = 'DISPATCHED'
           AND (
             ("dispatchedAt" >= $1 AND "dispatchedAt" <= $2)
             OR ("dispatchedAt" IS NULL AND "createdAt" >= $1 AND "createdAt" <= $2)
           )`,
        [startOfMonth, endOfMonth]
      ),
      query<{
        id: string;
        name: string;
        email: string | null;
        registeredIp: string | null;
        isActive: boolean;
        pausedByManager: boolean;
        lastSeenAt: Date | null;
        leadsAllowed: number | null;
        dailyTargetAmount: number;
        monthlyTargetAmount: number;
      }>(
        `SELECT "id", "name", "email", "registeredIp", "isActive", "pausedByManager", "lastSeenAt", "leadsAllowed", "dailyTargetAmount", "monthlyTargetAmount"
         FROM "User"
         WHERE "role" = 'AGENT' AND "approvalStatus" = 'APPROVED'
         ORDER BY "isActive" DESC, "name" ASC`
      ),
      query<{
        id: string;
        triggeredBy: string;
        messagesScanned: number;
        leadsCreated: number;
        duplicatesSkipped: number;
        errors: string | null;
        createdAt: Date;
      }>(
        `SELECT "id", "triggeredBy", "messagesScanned", "leadsCreated", "duplicatesSkipped", "errors", "createdAt"
         FROM "SyncLog"
         ORDER BY "createdAt" DESC
         LIMIT 6`
      ),
      // Always compute the 7-day trend independently of the selected dashboard time period
      query<{
        status: string;
        assignedAgentId: string | null;
        receivedAt: Date;
      }>(
        `SELECT "status", "assignedAgentId", "receivedAt"
         FROM "Lead"
         WHERE "receivedAt" >= $1 AND "receivedAt" <= $2`,
        [startOfSevenDays, endOfToday]
      ),
      query<{
        status: string;
        shipmentStatus: string | null;
        dispatchedAt: Date | null;
        createdAt: Date;
      }>(
        `SELECT "status", "shipmentStatus", "dispatchedAt", "createdAt"
         FROM "Order"
         WHERE "status" = 'DISPATCHED'
           AND (
             ("dispatchedAt" >= $1 AND "dispatchedAt" <= $2)
             OR ("dispatchedAt" IS NULL AND "createdAt" >= $1 AND "createdAt" <= $2)
           )`,
        [startOfSevenDays, endOfToday]
      ),
    ]);

  const leads = leadsRes.rows.map((l) => ({
    id: l.id,
    status: l.status,
    assignedAgentId: l.assignedAgentId,
    receivedAt: l.receivedAt,
    order: l.orderStatus ? { status: l.orderStatus } : null,
  }));
  const orders = ordersRes.rows;
  const todayDispatchedOrders = todayDispatchedRes.rows;
  const weekDispatchedOrders = weekDispatchedRes.rows;
  const monthDispatchedOrders = monthDispatchedRes.rows;
  const agents = agentsRes.rows;
  const recentSyncLogs = syncLogsRes.rows;

  // Single-pass aggregation across leads, orders, and today's dispatched orders
  const totalLeadsCame = leads.length;
  let totalLeadsDistributed = 0;
  let unassignedLeads = 0;
  let wrongNumberLeads = 0;

  const statusMap = new Map<string, number>();
  const agentActiveLeadsMap = new Map<string, number>();
  for (const row of activeLeadsRes?.rows ?? []) {
    agentActiveLeadsMap.set(row.agentId, row.activeLeadsCount);
  }

  const agentLeadStats = new Map<
    string,
    {
      distributed: number;
      contacted: number;
    }
  >();

  // Daily trend (always last 7 local days up to today, independent of time-period filter)
  const dailyTrendMap = new Map<
    string,
    {
      date: string;
      leadsCame: number;
      leadsDistributed: number;
      ordersDispatched: number;
      ordersDelivered: number;
      ordersRto: number;
    }
  >();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    const key = toLocalDateKey(d);
    dailyTrendMap.set(key, {
      date: key,
      leadsCame: 0,
      leadsDistributed: 0,
      ordersDispatched: 0,
      ordersDelivered: 0,
      ordersRto: 0,
    });
  }

  for (const lead of trendLeadsRes?.rows ?? []) {
    const isWrong = lead.status === "WRONG_NUMBER";
    const dayKey = toLocalDateKey(lead.receivedAt);
    const bucket = dailyTrendMap.get(dayKey);
    if (bucket) {
      bucket.leadsCame += 1;
      if (lead.assignedAgentId && !isWrong) {
        bucket.leadsDistributed += 1;
      }
    }
  }

  for (const order of trendOrdersRes?.rows ?? []) {
    const dt = order.dispatchedAt ?? order.createdAt;
    const dayKey = toLocalDateKey(dt);
    const bucket = dailyTrendMap.get(dayKey);
    if (!bucket) continue;
    bucket.ordersDispatched += 1;
    const shipStatus = order.shipmentStatus ?? "IN_TRANSIT";
    if (shipStatus === "DELIVERED") {
      bucket.ordersDelivered += 1;
    } else if (shipStatus === "RTO") {
      bucket.ordersRto += 1;
    }
  }

  for (const lead of leads) {
    statusMap.set(lead.status, (statusMap.get(lead.status) ?? 0) + 1);

    const isWrong = lead.status === "WRONG_NUMBER";
    if (isWrong) {
      wrongNumberLeads += 1;
    } else if (lead.assignedAgentId !== null) {
      totalLeadsDistributed += 1;
      let stats = agentLeadStats.get(lead.assignedAgentId);
      if (!stats) {
        stats = {
          distributed: 0,
          contacted: 0,
        };
        agentLeadStats.set(lead.assignedAgentId, stats);
      }
      stats.distributed += 1;
      if (!["NEW", "ASSIGNED"].includes(lead.status)) {
        stats.contacted += 1;
      }
    } else {
      unassignedLeads += 1;
    }
  }

  let ordersPendingConfirmation = 0;
  let ordersConfirmed = 0;
  let ordersDispatched = 0;
  let ordersCancelled = 0;
  let dispatchedRevenue = 0;
  let shipmentsInTransit = 0;
  let inTransitRevenue = 0;
  let shipmentsDelivered = 0;
  let deliveredRevenue = 0;
  let shipmentsRto = 0;
  let rtoRevenue = 0;
  let stuckInTransitCount = 0;
  const fiveDaysAgoMs = Date.now() - 5 * 24 * 60 * 60 * 1000;

  const agentOrderStats = new Map<
    string,
    {
      submitted: number;
      confirmedOrDispatched: number;
      dispatched: number;
      delivered: number;
      rto: number;
      revenue: number;
    }
  >();

  for (const order of orders) {
    let agStats = agentOrderStats.get(order.agentId);
    if (!agStats) {
      agStats = {
        submitted: 0,
        confirmedOrDispatched: 0,
        dispatched: 0,
        delivered: 0,
        rto: 0,
        revenue: 0,
      };
      agentOrderStats.set(order.agentId, agStats);
    }
    agStats.submitted += 1;

    if (order.status === "PENDING_CONFIRMATION") {
      ordersPendingConfirmation += 1;
    } else if (order.status === "CONFIRMED") {
      ordersConfirmed += 1;
      agStats.confirmedOrDispatched += 1;
    } else if (order.status === "DISPATCHED") {
      ordersDispatched += 1;
      dispatchedRevenue += order.totalAmount;
      agStats.confirmedOrDispatched += 1;
      agStats.dispatched += 1;
      agStats.revenue += order.totalAmount;

      const shipStatus = order.shipmentStatus ?? "IN_TRANSIT";
      if (shipStatus === "DELIVERED") {
        shipmentsDelivered += 1;
        deliveredRevenue += order.totalAmount;
        agStats.delivered += 1;
      } else if (shipStatus === "RTO") {
        shipmentsRto += 1;
        rtoRevenue += order.totalAmount;
        agStats.rto += 1;
      } else {
        const dt = order.dispatchedAt ?? order.createdAt;
        shipmentsInTransit += 1;
        inTransitRevenue += order.totalAmount;
        if (dt.getTime() < fiveDaysAgoMs) {
          stuckInTransitCount += 1;
        }
      }
    } else if (order.status === "CANCELLED") {
      ordersCancelled += 1;
    }
  }

  let dailyInTransitAmountTotal = 0;
  const agentDailyInTransitMap = new Map<string, number>();
  for (const ord of todayDispatchedOrders) {
    dailyInTransitAmountTotal += ord.totalAmount;
    agentDailyInTransitMap.set(
      ord.agentId,
      (agentDailyInTransitMap.get(ord.agentId) ?? 0) + ord.totalAmount
    );
  }

  const agentWeeklyInTransitMap = new Map<string, number>();
  for (const ord of weekDispatchedOrders) {
    agentWeeklyInTransitMap.set(
      ord.agentId,
      (agentWeeklyInTransitMap.get(ord.agentId) ?? 0) + ord.totalAmount
    );
  }

  const agentMonthlyInTransitMap = new Map<string, number>();
  for (const ord of monthDispatchedOrders) {
    agentMonthlyInTransitMap.set(
      ord.agentId,
      (agentMonthlyInTransitMap.get(ord.agentId) ?? 0) + ord.totalAmount
    );
  }

  const overallConversionRate = roundPct(
    ordersDispatched,
    totalLeadsDistributed
  );

  const statusBreakdown = Array.from(statusMap.entries()).map(
    ([status, count]) => ({ status, count })
  );

  const agentMetrics: AgentPerformanceMetric[] = agents.map((agent) => {
    const lStats = agentLeadStats.get(agent.id);
    const oStats = agentOrderStats.get(agent.id);
    const leadsDistributed = lStats?.distributed ?? 0;
    const leadsContacted = lStats?.contacted ?? 0;
    const ordersSubmitted = oStats?.submitted ?? 0;
    const confirmedCount = oStats?.confirmedOrDispatched ?? 0;
    const agentDispatchedCount = oStats?.dispatched ?? 0;
    const activeLeadsCount = agentActiveLeadsMap.get(agent.id) ?? 0;
    const agentRevenue = oStats?.revenue ?? 0;

    const agentDailyInTransit = agentDailyInTransitMap.get(agent.id) ?? 0;
    const dailyTargetAmount = agent.dailyTargetAmount ?? 5000;
    const dailyTargetHit =
      dailyTargetAmount > 0 && agentDailyInTransit >= dailyTargetAmount;

    const agentWeeklyInTransit = agentWeeklyInTransitMap.get(agent.id) ?? 0;
    const agentMonthlyInTransit = agentMonthlyInTransitMap.get(agent.id) ?? 0;
    const monthlyTargetAmount = agent.monthlyTargetAmount ?? 150000;
    const monthlyTargetHit =
      monthlyTargetAmount > 0 && agentMonthlyInTransit >= monthlyTargetAmount;

    return {
      agentId: agent.id,
      agentName: agent.name,
      email:
        agent.email ??
        (agent.registeredIp ? `IP: ${agent.registeredIp}` : "Agent"),
      isActive: agent.isActive,
      pausedByManager: agent.pausedByManager ?? false,
      isOnline: isAgentOnline(agent.lastSeenAt),
      leadsAllowed: agent.leadsAllowed ?? null,
      leadsDistributed,
      activeLeadsCount,
      leadsContacted,
      ordersSubmitted,
      ordersConfirmed: confirmedCount,
      ordersDispatched: agentDispatchedCount,
      ordersDelivered: oStats?.delivered ?? 0,
      ordersRto: oStats?.rto ?? 0,
      deliveryRate: roundPct(
        oStats?.delivered ?? 0,
        (oStats?.delivered ?? 0) + (oStats?.rto ?? 0)
      ),
      conversionRate: roundPct(agentDispatchedCount, leadsDistributed),
      dispatchedRevenue: agentRevenue,
      dailyInTransitAmount: agentDailyInTransit,
      dailyTargetAmount,
      dailyTargetHit,
      weeklyInTransitAmount: agentWeeklyInTransit,
      monthlyInTransitAmount: agentMonthlyInTransit,
      monthlyTargetAmount,
      monthlyTargetHit,
    };
  });

  return {
    summary: {
      totalLeadsCame,
      totalLeadsDistributed,
      unassignedLeads,
      wrongNumberLeads,
      ordersPendingConfirmation,
      ordersConfirmed,
      ordersDispatched,
      ordersCancelled,
      overallConversionRate,
      dispatchedRevenue,
      dailyInTransitAmount: dailyInTransitAmountTotal,
      shipmentsInTransit,
      inTransitRevenue,
      shipmentsDelivered,
      deliveredRevenue,
      shipmentsRto,
      rtoRevenue,
      rtoRate: roundPct(shipmentsRto, shipmentsDelivered + shipmentsRto),
      stuckInTransitCount,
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
