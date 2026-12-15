"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Globe, Search, Users } from "lucide-react";
import { AppShell, type ClientUser } from "@/components/AppShell";
import { useRealtimeEvents } from "@/lib/use-realtime-events";
import { USER_ROLE_LABELS, type UserRole } from "@/lib/constants";

interface AgentRow {
  id: string;
  name: string;
  email: string | null;
  role?: string;
  registeredIp: string | null;
  lastLoginIp: string | null;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED" | "LEFT";
  isActive: boolean;
  pausedByManager?: boolean;
  isOnline?: boolean;
  leadsAllowed: number | null;
  dailyTargetAmount: number;
  monthlyTargetAmount: number;
  _count: { assignedLeads: number; submittedOrders: number };
}

function getStatusBadge(agent: AgentRow) {
  if (agent.approvalStatus === "PENDING") {
    return (
      <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-xs font-semibold text-amber-700">
        Pending Approval
      </span>
    );
  }
  if (agent.approvalStatus === "REJECTED") {
    return (
      <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
        Declined
      </span>
    );
  }
  if (agent.approvalStatus === "LEFT") {
    return (
      <span className="rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
        Left
      </span>
    );
  }
  if (agent.pausedByManager) {
    return (
      <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700">
        Paused by Manager
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
        agent.isOnline
          ? "bg-emerald-50 text-emerald-700"
          : "bg-slate-100 text-slate-600"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          agent.isOnline ? "bg-emerald-500" : "bg-slate-400"
        }`}
      />
      {agent.isOnline ? "Online" : "Offline"}
    </span>
  );
}

function AgentsListContent({ user }: { user: ClientUser }) {
  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "ALL" | "APPROVED" | "PENDING" | "LEFT" | "REJECTED"
  >("ALL");
  const [roleFilter, setRoleFilter] = useState<string>(
    user.role === "ADMIN" ? "AGENT" : "ALL"
  );

  const loadAgents = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const res = await fetch("/api/agents", { cache: "no-store" });
      if (res.ok) {
        const json = await res.json();
        setAgents(json.agents ?? []);
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAgents();
  }, [loadAgents]);

  useRealtimeEvents(["agents", "leads", "orders"], () => {
    void loadAgents(true);
  });

  if (user.role !== "ADMIN" && user.role !== "TEAM_LEAD") {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        Only Admins and Team Leads can view the Agents directory.
      </div>
    );
  }

  const visibleAgents = agents.filter((a) => a.approvalStatus !== "REJECTED");

  const filtered = visibleAgents.filter((agent) => {
    if (statusFilter !== "ALL" && agent.approvalStatus !== statusFilter) {
      return false;
    }
    if (roleFilter !== "ALL" && agent.role !== roleFilter) {
      return false;
    }
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      agent.name.toLowerCase().includes(q) ||
      (agent.registeredIp ?? "").toLowerCase().includes(q) ||
      (agent.email ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold text-slate-900">
            <Users className="h-6 w-6 text-indigo-600" />
            {user.role === "ADMIN" ? "Team" : "Agents"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {user.role === "ADMIN"
              ? "View all team accounts, their roles, and click any member to update their profile, targets, or status."
              : "View all agents, their current status, and click any agent to view targets or status."}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by agent name, IP address, or email..."
            className="w-full rounded-lg border border-slate-200 py-2 pr-3 pl-9 text-sm outline-none focus:border-indigo-500"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) =>
            setStatusFilter(
              e.target.value as
                | "ALL"
                | "APPROVED"
                | "PENDING"
                | "LEFT"
                | "REJECTED"
            )
          }
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-500"
        >
          <option value="ALL">All Statuses ({visibleAgents.length})</option>
          <option value="APPROVED">Approved</option>
          <option value="PENDING">Pending</option>
          <option value="LEFT">Left</option>
        </select>
      </div>

      {user.role === "ADMIN" && (
        <div className="flex flex-wrap gap-2">
          {[
            { key: "AGENT", label: "Calling Agent" },
            { key: "CONFIRMATION_EXECUTIVE", label: "Confirmation Executive" },
            { key: "DISPATCH_EXECUTIVE", label: "Dispatch Executive" },
            { key: "LOGISTICS_EXECUTIVE", label: "Logistics Executive" },
            { key: "TEAM_LEAD", label: "Team Lead" },
          ].map((tab) => {
            const count = visibleAgents.filter((a) => a.role === tab.key).length;
            const active = roleFilter === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => setRoleFilter(tab.key)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "border-indigo-600 bg-indigo-600 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {tab.label} ({count})
              </button>
            );
          })}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading agents...
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No agents found matching your filters.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filtered.map((agent) => (
              <Link
                key={agent.id}
                href={`/agents/${agent.id}`}
                className="flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-slate-50"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-semibold text-slate-900">
                      {agent.name}
                    </span>
                    {agent.role && (
                      <span className="inline-flex items-center rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-medium text-indigo-700">
                        {USER_ROLE_LABELS[agent.role as UserRole] ?? agent.role}
                      </span>
                    )}
                    {getStatusBadge(agent)}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                    {agent.registeredIp && (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                        <Globe className="h-3 w-3" /> {agent.registeredIp}
                      </span>
                    )}
                    {agent.role === "AGENT" ? (
                      <>
                        <span>• {agent._count.assignedLeads} leads</span>
                        <span>• {agent._count.submittedOrders} orders</span>
                        <span>
                          • Daily ₹{agent.dailyTargetAmount.toLocaleString("en-IN")}
                        </span>
                        <span>
                          • Monthly ₹
                          {agent.monthlyTargetAmount.toLocaleString("en-IN")}
                        </span>
                      </>
                    ) : (
                      <span>{agent.email || "Team Account"}</span>
                    )}
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export default function AgentsPage() {
  return <AppShell>{(user) => <AgentsListContent user={user} />}</AppShell>;
}
