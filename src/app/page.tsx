"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  Inbox,
  PackageCheck,
  PhoneOff,
  RefreshCw,
  TrendingUp,
  UserCheck,
} from "lucide-react";
import { AppShell, ClientUser } from "@/components/AppShell";
import { useRealtimeEvents } from "@/lib/use-realtime-events";
import type { DashboardAnalytics } from "@/lib/analytics";
import { LEAD_STATUS_LABELS, LeadStatus } from "@/lib/constants";

function DashboardContent({ user }: { user: ClientUser }) {
  const [range, setRange] = useState<"today" | "week" | "month">("today");
  const [agentSearch, setAgentSearch] = useState("");
  const [data, setData] = useState<DashboardAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionBusy, setActionBusy] = useState(false);
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const loadAnalytics = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const res = await fetch(`/api/dashboard?range=${range}`);
        if (res.ok) {
          setData(await res.json());
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [range]
  );

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  useRealtimeEvents(["leads", "orders", "agents"], () => {
    void loadAnalytics(true);
  });

  async function handleSyncGmail() {
    setActionBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/gmail/sync", { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          text: json.error || "Gmail sync failed. Check Settings.",
        });
      } else {
        setBanner({
          type: "success",
          text: `Gmail synced: scanned ${json.messagesScanned} emails, created ${json.leadsCreated} leads (${json.duplicatesSkipped} duplicates skipped).`,
        });
        await loadAnalytics();
      }
    } finally {
      setActionBusy(false);
    }
  }

  const summary = data?.summary;
  const maxTrendValue = Math.max(
    1,
    ...(data?.dailyTrend.map((d) => Math.max(d.leadsCame, d.ordersDispatched)) ?? [1])
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            Performance &amp; Conversion Dashboard
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Live visibility from Gmail Meta leads through agent calling to manager order dispatch.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-1 shadow-xs">
            {(
              [
                ["today", "Today"],
                ["week", "This Week"],
                ["month", "This Month"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                onClick={() => setRange(key)}
                className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                  range === key
                    ? "bg-indigo-600 text-white"
                    : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {user.role === "ADMIN" && (
            <button
              onClick={handleSyncGmail}
              disabled={actionBusy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs transition hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${actionBusy ? "animate-spin" : ""}`} />
              Sync Gmail
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm font-medium ${
            banner.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          <span>{banner.text}</span>
          <button
            onClick={() => setBanner(null)}
            className="ml-4 text-xs underline opacity-80 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Primary KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Leads That Came
            </span>
            <div className="rounded-lg bg-blue-50 p-2 text-blue-600">
              <Inbox className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">
            {loading ? "—" : summary?.totalLeadsCame ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Scraped from Gmail, simulator &amp; manual entry
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Distributed to Agents
            </span>
            <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
              <UserCheck className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">
            {loading ? "—" : summary?.totalLeadsDistributed ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            {summary?.unassignedLeads ?? 0} unassigned in queue
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Wrong Number
            </span>
            <div className="rounded-lg bg-orange-50 p-2 text-orange-600">
              <PhoneOff className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">
            {loading ? "—" : summary?.wrongNumberLeads ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Excluded from distributed &amp; conversion rate
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Orders Dispatched
            </span>
            <div className="rounded-lg bg-emerald-50 p-2 text-emerald-600">
              <PackageCheck className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">
            {loading ? "—" : summary?.ordersDispatched ?? 0}
          </div>
          <div className="mt-1 flex flex-wrap gap-2 text-xs text-slate-500">
            <span>{summary?.ordersPendingConfirmation ?? 0} pending</span>
            <span>•</span>
            <span>{summary?.ordersConfirmed ?? 0} confirmed</span>
            <span>•</span>
            <span className="font-semibold text-emerald-700">
              ₹{(summary?.dailyInTransitAmount ?? 0).toLocaleString("en-IN")} in transit today
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Overall Conversion Rate
            </span>
            <div className="rounded-lg bg-amber-50 p-2 text-amber-600">
              <TrendingUp className="h-4 w-4" />
            </div>
          </div>
          <div className="mt-3 text-3xl font-bold text-slate-900">
            {loading ? "—" : `${summary?.overallConversionRate ?? 0}%`}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            Dispatched orders ÷ distributed leads (₹
            {(summary?.dispatchedRevenue ?? 0).toLocaleString("en-IN")})
          </div>
        </div>
      </div>

      {/* Logistics Summary Cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            In Transit
          </div>
          <div className="mt-2 text-2xl font-bold text-sky-700">
            {loading ? "—" : summary?.shipmentsInTransit ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            ₹{(summary?.inTransitRevenue ?? 0).toLocaleString("en-IN")} out for delivery
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Delivered
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-700">
            {loading ? "—" : summary?.shipmentsDelivered ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            ₹{(summary?.deliveredRevenue ?? 0).toLocaleString("en-IN")} realized
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            RTO
          </div>
          <div className="mt-2 text-2xl font-bold text-rose-700">
            {loading ? "—" : `${summary?.shipmentsRto ?? 0} (${summary?.rtoRate ?? 0}%)`}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            ₹{(summary?.rtoRevenue ?? 0).toLocaleString("en-IN")} returned
          </div>
        </div>
        <Link
          href="/orders?stuck=true"
          className="block rounded-xl border border-slate-200 bg-white p-4 shadow-xs transition hover:border-amber-300 hover:bg-amber-50/30"
        >
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-slate-500">
            <span>Stuck &gt; 5 Days</span>
            <ArrowRight className="h-3.5 w-3.5 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-700">
            {loading ? "—" : summary?.stuckInTransitCount ?? 0}
          </div>
          <div className="mt-1 text-xs text-slate-500">
            In-transit shipments needing follow-up
          </div>
        </Link>
      </div>

      {/* Per-Agent Conversion Rate Table */}
      <div className="rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col gap-2 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Conversion Rate for Every Agent
            </h2>
            <p className="text-xs text-slate-500">
              Conversion Rate = Dispatched Orders ÷ Distributed Leads × 100
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="search"
              value={agentSearch}
              onChange={(e) => setAgentSearch(e.target.value)}
              placeholder="Search agent..."
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-indigo-500"
            />
            <Link
              href="/orders"
              className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
            >
              Go to Order Dispatch Queue <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-500 uppercase">
              <tr>
                <th className="px-5 py-3">Agent</th>
                <th className="px-4 py-3 text-right">Distributed / Allowed</th>
                <th className="px-4 py-3 text-right">Contacted</th>
                <th className="px-4 py-3 text-right">Submitted</th>
                <th className="px-4 py-3 text-right">Dispatched</th>
                <th className="px-4 py-3 text-right">Delivered / RTO</th>
                <th className="px-4 py-3">
                  {range === "month"
                    ? "Monthly / Target"
                    : range === "week"
                      ? "In-Transit This Week / Target"
                      : "In-Transit Today / Target"}
                </th>
                <th className="px-5 py-3">Conversion Rate</th>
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
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-slate-900">
                        {agent.agentName}
                      </span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          agent.isActive
                            ? "bg-emerald-50 text-emerald-700"
                            : agent.pausedByManager
                            ? "bg-rose-50 text-rose-700"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        {agent.isActive
                          ? "Online • Active"
                          : agent.pausedByManager
                          ? "Paused by Manager"
                          : "Offline • Paused"}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">{agent.email}</div>
                  </td>
                  <td className="px-4 py-3.5 text-right font-medium text-slate-700">
                    {agent.activeLeadsCount}
                    <span className="text-xs text-slate-400">
                      {" "}
                      / {agent.leadsAllowed === null ? "No limit" : agent.leadsAllowed}
                    </span>
                    {agent.activeLeadsCount !== agent.leadsDistributed && (
                      <div className="text-[11px] font-normal text-slate-400">
                        {agent.leadsDistributed} total
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5 text-right text-slate-600">
                    {agent.leadsContacted}
                  </td>
                  <td className="px-4 py-3.5 text-right text-slate-600">
                    {agent.ordersSubmitted}
                  </td>
                  <td className="px-4 py-3.5 text-right font-semibold text-emerald-700">
                    {agent.ordersDispatched}
                  </td>
                  <td className="px-4 py-3.5 text-right text-xs font-semibold">
                    <span className="text-emerald-700">{agent.ordersDelivered}</span>
                    {" / "}
                    <span className="text-rose-700">{agent.ordersRto}</span>
                    <div className="text-[10px] font-normal text-slate-500">
                      {agent.deliveryRate}% del.
                    </div>
                  </td>
                  <td className="px-4 py-3.5">
                    {(() => {
                      const amount =
                        range === "month"
                          ? agent.monthlyInTransitAmount
                          : range === "week"
                            ? agent.weeklyInTransitAmount
                            : agent.dailyInTransitAmount;
                      const target =
                        range === "month"
                          ? agent.monthlyTargetAmount
                          : range === "week"
                            ? agent.dailyTargetAmount * 7
                            : agent.dailyTargetAmount;
                      const hit = target > 0 && amount >= target;
                      const pct = target > 0 ? Math.min(100, Math.round((amount / target) * 100)) : 0;
                      return (
                        <>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-900">
                              ₹{amount.toLocaleString("en-IN")}
                            </span>
                            <span className="text-xs text-slate-500">
                              / ₹{target.toLocaleString("en-IN")}
                            </span>
                            {hit && (
                              <span
                                title="Target achieved!"
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                Target Hit
                              </span>
                            )}
                          </div>
                          <div className="mt-1 h-1.5 w-32 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full transition-all ${
                                hit ? "bg-emerald-500" : "bg-amber-500"
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </>
                      );
                    })()}
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-3">
                      <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-indigo-600 transition-all"
                          style={{
                            width: `${Math.min(100, agent.conversionRate)}%`,
                          }}
                        />
                      </div>
                      <span className="w-12 text-right font-bold text-slate-900">
                        {agent.conversionRate}%
                      </span>
                    </div>
                  </td>
                </tr>
              ))}
              {(!data || data.agentMetrics.length === 0) && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-8 text-center text-sm text-slate-500"
                  >
                    No agents found yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Bottom Grid: 7-Day Activity & Status Breakdown + Sync Logs */}
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="text-sm font-bold text-slate-900">
            7-Day Lead &amp; Dispatch Trend
          </h3>
          <p className="mt-0.5 text-xs text-slate-500">
            Daily Meta leads incoming vs. orders dispatched
          </p>

          <div className="mt-5 flex h-44 items-end gap-3">
            {data?.dailyTrend.map((day) => {
              const leadsH = Math.round((day.leadsCame / maxTrendValue) * 100);
              const dispH = Math.round(
                (day.ordersDispatched / maxTrendValue) * 100
              );
              return (
                <div
                  key={day.date}
                  className="flex flex-1 flex-col items-center gap-1.5"
                >
                  <div className="flex h-32 w-full items-end justify-center gap-1">
                    <div
                      title={`Leads: ${day.leadsCame}`}
                      className="w-3 rounded-t bg-indigo-500 transition-all"
                      style={{ height: `${Math.max(4, leadsH)}%` }}
                    />
                    <div
                      title={`Dispatched: ${day.ordersDispatched}`}
                      className="w-3 rounded-t bg-emerald-500 transition-all"
                      style={{ height: `${Math.max(4, dispH)}%` }}
                    />
                  </div>
                  <div className="text-[10px] font-medium text-slate-500">
                    {day.date.slice(5)}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex items-center gap-4 text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />
              Leads Came
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />
              Orders Dispatched
            </span>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h3 className="text-sm font-bold text-slate-900">
            Lead Pipeline &amp; Recent Scraper Runs
          </h3>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {data?.statusBreakdown.map((item) => (
              <div
                key={item.status}
                className="flex items-center justify-between rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
              >
                <span className="font-medium text-slate-700">
                  {LEAD_STATUS_LABELS[item.status as LeadStatus] ?? item.status}
                </span>
                <span className="font-bold text-slate-900">{item.count}</span>
              </div>
            ))}
          </div>

          <div className="mt-5 border-t border-slate-100 pt-4">
            <div className="mb-2 text-xs font-semibold text-slate-500 uppercase">
              Recent Ingestion Logs
            </div>
            <div className="space-y-2">
              {data?.recentSyncLogs.slice(0, 3).map((log) => (
                <div
                  key={log.id}
                  className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-slate-800">
                      {log.triggeredBy}
                    </span>
                    <span className="ml-2 text-slate-500">
                      {log.leadsCreated} created / {log.messagesScanned} scanned
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-400">
                    {new Date(log.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
              {(!data || data.recentSyncLogs.length === 0) && (
                <div className="text-xs text-slate-400">No sync runs yet.</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function DashboardPage() {
  return <AppShell>{(user) => <DashboardContent user={user} />}</AppShell>;
}
