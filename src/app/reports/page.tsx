"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";
import { AppShell, ClientUser } from "@/components/AppShell";
import { useRealtimeEvents } from "@/lib/use-realtime-events";
import type { DashboardAnalytics } from "@/lib/analytics";

function getCurrentMonthValue(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function ReportsContent({ user }: { user: ClientUser }) {
  const [month, setMonth] = useState<string>(getCurrentMonthValue);
  const [agentSearch, setAgentSearch] = useState("");
  const [data, setData] = useState<DashboardAnalytics | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReport = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetch(`/api/dashboard?month=${encodeURIComponent(month)}`);
        if (res.ok) {
          setData(await res.json());
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [month]
  );

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  useRealtimeEvents(["orders", "leads", "agents"], () => {
    void loadReport(true);
  });

  if (user.role !== "ADMIN" && user.role !== "TEAM_LEAD") {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Monthly reports are only available to Admins and Team Leads.
      </div>
    );
  }

  const summary = data?.summary;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Monthly Performance Report
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Historical monthly leads, conversions, logistics, and agent target attainment.
          </p>
        </div>
        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-xs">
          <CalendarDays className="h-4 w-4 text-indigo-600" />
          <input
            type="month"
            value={month}
            onChange={(e) => setMonth(e.target.value)}
            className="text-sm font-medium text-slate-800 outline-none"
          />
        </div>
      </div>

      {/* Monthly Summary KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Leads Came
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900">
            {loading ? "—" : summary?.totalLeadsCame ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Distributed: {summary?.totalLeadsDistributed ?? 0}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Dispatched Revenue
          </div>
          <div className="mt-2 text-2xl font-bold text-indigo-700">
            {loading
              ? "—"
              : `₹${(summary?.dispatchedRevenue ?? 0).toLocaleString("en-IN")}`}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {summary?.ordersDispatched ?? 0} orders ({summary?.overallConversionRate ?? 0}% conv.)
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Delivered Revenue
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-700">
            {loading
              ? "—"
              : `₹${(summary?.deliveredRevenue ?? 0).toLocaleString("en-IN")}`}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {summary?.shipmentsDelivered ?? 0} delivered
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            RTO
          </div>
          <div className="mt-2 text-2xl font-bold text-rose-700">
            {loading
              ? "—"
              : `${summary?.shipmentsRto ?? 0} (${summary?.rtoRate ?? 0}%)`}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            ₹{(summary?.rtoRevenue ?? 0).toLocaleString("en-IN")} returned
          </div>
        </div>
      </div>

      {/* Per-Agent Monthly Breakdown */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <h2 className="text-base font-bold text-slate-900">
            Agent Monthly Breakdown ({month})
          </h2>
          <input
            type="search"
            value={agentSearch}
            onChange={(e) => setAgentSearch(e.target.value)}
            placeholder="Search agent..."
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-indigo-500"
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Agent</th>
                <th className="px-4 py-3 text-right">Distributed</th>
                <th className="px-4 py-3 text-right">Submitted</th>
                <th className="px-4 py-3 text-right">Dispatched</th>
                <th className="px-4 py-3 text-right">Delivered / RTO</th>
                <th className="px-4 py-3 text-right">Revenue</th>
                <th className="px-5 py-3 text-right">Conversion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data?.agentMetrics
                .filter((agent) => {
                  const q = agentSearch.trim().toLowerCase();
                  if (!q) return true;
                  return (
                    agent.agentName.toLowerCase().includes(q) ||
                    agent.email.toLowerCase().includes(q)
                  );
                })
                .map((agent) => (
                <tr key={agent.agentId} className="hover:bg-slate-50/70">
                  <td className="px-5 py-3.5 font-semibold text-slate-900">
                    {agent.agentName}
                  </td>
                  <td className="px-4 py-3.5 text-right text-slate-700">
                    {agent.leadsDistributed}
                  </td>
                  <td className="px-4 py-3.5 text-right text-slate-700">
                    {agent.ordersSubmitted}
                  </td>
                  <td className="px-4 py-3.5 text-right font-semibold text-emerald-700">
                    {agent.ordersDispatched}
                  </td>
                  <td className="px-4 py-3.5 text-right text-xs font-semibold">
                    <span className="text-emerald-700">{agent.ordersDelivered}</span>
                    {" / "}
                    <span className="text-rose-700">{agent.ordersRto}</span>
                  </td>
                  <td className="px-4 py-3.5 text-right font-medium text-slate-900">
                    ₹{agent.dispatchedRevenue.toLocaleString("en-IN")}
                  </td>
                  <td className="px-5 py-3.5 text-right font-bold text-slate-900">
                    {agent.conversionRate}%
                  </td>
                </tr>
              ))}
              {(!data || data.agentMetrics.length === 0) && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-8 text-center text-sm text-slate-500"
                  >
                    No agent data for this month.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

export default function ReportsPage() {
  return (
    <AppShell>
      {(user) => <ReportsContent user={user} />}
    </AppShell>
  );
}
