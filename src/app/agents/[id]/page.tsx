"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  Globe,
  KeyRound,
  Save,
  Trash2,
  UserCheck,
} from "lucide-react";
import { AppShell, type ClientUser } from "@/components/AppShell";
import { useRealtimeEvents } from "@/lib/use-realtime-events";
import { USER_ROLE_LABELS, type UserRole } from "@/lib/constants";

interface RecentLead {
  id: string;
  name: string;
  phone: string | null;
  status: string;
  createdAt: string;
}

interface RecentOrder {
  id: string;
  productName: string;
  totalAmount: number;
  status: string;
  createdAt: string;
}

interface AgentOption {
  id: string;
  name: string;
  approvalStatus: string;
}

interface AgentDetail {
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
  recentLeads?: RecentLead[];
  recentOrders?: RecentOrder[];
}

function AgentProfileContent({ user }: { user: ClientUser }) {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const agentId = params.id;

  const [agent, setAgent] = useState<AgentDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const [leadsAllowed, setLeadsAllowed] = useState("");
  const [dailyTarget, setDailyTarget] = useState("5000");
  const [monthlyTarget, setMonthlyTarget] = useState("150000");
  const [ipInput, setIpInput] = useState("");
  const [nameInput, setNameInput] = useState("");
  const [roleInput, setRoleInput] = useState("AGENT");
  const [newPassword, setNewPassword] = useState("");
  const [otherAgents, setOtherAgents] = useState<AgentOption[]>([]);
  const [reassignTarget, setReassignTarget] = useState<string>("");

  const loadAgent = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      try {
        const [res, listRes] = await Promise.all([
          fetch(`/api/agents/${agentId}`, { cache: "no-store" }),
          fetch("/api/agents", { cache: "no-store" }),
        ]);
        if (res.ok) {
          const json = await res.json();
          const a: AgentDetail = json.agent;
          setAgent(a);
          if (!silent) {
            setLeadsAllowed(
              a.leadsAllowed === null || a.leadsAllowed === undefined
                ? ""
                : String(a.leadsAllowed)
            );
            setDailyTarget(String(a.dailyTargetAmount ?? 5000));
            setMonthlyTarget(String(a.monthlyTargetAmount ?? 150000));
            setIpInput(a.registeredIp ?? "");
            setNameInput(a.name ?? "");
            setRoleInput(a.role ?? "AGENT");
          }
        } else if (!silent) {
          setAgent(null);
        }
        if (listRes.ok) {
          const listJson = await listRes.json();
          const activeOthers = (listJson.agents ?? []).filter(
            (a: AgentOption) => a.id !== agentId && a.approvalStatus === "APPROVED"
          );
          setOtherAgents(activeOthers);
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [agentId]
  );

  useEffect(() => {
    loadAgent();
  }, [loadAgent]);

  useRealtimeEvents(["agents", "leads", "orders"], () => {
    void loadAgent(true);
  });

  if (user.role !== "ADMIN" && user.role !== "TEAM_LEAD") {
    return (
      <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
        Only Admins and Team Leads can manage agent profiles.
      </div>
    );
  }

  async function patchAgent(payload: Record<string, unknown>, successMsg: string) {
    setSaving(true);
    setToast(null);
    try {
      const res = await fetch(`/api/agents/${agentId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setToast({ type: "success", text: successMsg });
        await loadAgent();
      } else {
        setToast({
          type: "error",
          text: json.error || "Failed to update agent.",
        });
      }
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveTargets(e: React.FormEvent) {
    e.preventDefault();
    const parsedLeads =
      leadsAllowed.trim() === "" ? null : Number(leadsAllowed);
    const parsedDaily = Number(dailyTarget);
    const parsedMonthly = Number(monthlyTarget);

    if (
      (parsedLeads !== null &&
        (!Number.isInteger(parsedLeads) || parsedLeads < 0)) ||
      !Number.isFinite(parsedDaily) ||
      parsedDaily < 0 ||
      !Number.isFinite(parsedMonthly) ||
      parsedMonthly < 0
    ) {
      setToast({
        type: "error",
        text: "Enter valid non-negative numbers for limits and targets.",
      });
      return;
    }

    await patchAgent(
      {
        leadsAllowed: parsedLeads,
        dailyTargetAmount: parsedDaily,
        monthlyTargetAmount: parsedMonthly,
      },
      "Target limits updated."
    );
  }

  async function handleSaveIp(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = ipInput.trim();
    await patchAgent(
      { registeredIp: trimmed === "" ? null : trimmed },
      trimmed === ""
        ? "IP address cleared."
        : `IP address updated to ${trimmed}.`
    );
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 6) {
      setToast({
        type: "error",
        text: "Password must be at least 6 characters.",
      });
      return;
    }
    await patchAgent({ password: newPassword }, "Agent password updated.");
    setNewPassword("");
  }

  async function handleDelete() {
    if (!agent) return;
    if (!confirm(`Delete agent "${agent.name}"?`)) return;
    const res = await fetch(`/api/agents/${agent.id}`, { method: "DELETE" });
    if (res.ok) {
      router.push("/agents");
    } else {
      const json = await res.json().catch(() => ({}));
      setToast({
        type: "error",
        text: json.error || "Failed to delete agent.",
      });
    }
  }

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Loading agent profile...
      </div>
    );
  }

  if (!agent) {
    return (
      <div className="space-y-4">
        <Link
          href="/agents"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-indigo-600 hover:text-indigo-700"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Agents
        </Link>
        <div className="rounded-xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-800">
          Agent not found.
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Link
            href="/agents"
            className="mb-2 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Agents
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900">{agent.name}</h1>
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">
              {agent.approvalStatus === "APPROVED"
                ? agent.pausedByManager
                  ? "Paused by Manager"
                  : agent.isOnline
                  ? "Online"
                  : "Offline"
                : agent.approvalStatus}
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {agent.role && (
              <span className="font-semibold text-indigo-700">
                {USER_ROLE_LABELS[agent.role as UserRole] ?? agent.role}
              </span>
            )}
            {agent.role === "AGENT" ? (
              <>
                {" • "}
                {agent._count.assignedLeads} assigned leads •{" "}
                {agent._count.submittedOrders} submitted orders
                {agent.registeredIp ? ` • Current IP: ${agent.registeredIp}` : ""}
              </>
            ) : agent.email ? (
              ` • ${agent.email}`
            ) : null}
          </p>
        </div>

        {user.role === "ADMIN" && agent.role !== "ADMIN" && (
          <div className="flex flex-wrap items-center gap-2">
            {agent.approvalStatus === "APPROVED" ? (
              <>
                {agent.role === "AGENT" && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() =>
                      patchAgent(
                        { isActive: Boolean(agent.pausedByManager) },
                        agent.pausedByManager
                          ? "Agent allowed back into the pool."
                          : "Agent paused."
                      )
                    }
                    className={`rounded-lg px-3 py-2 text-xs font-semibold transition ${
                      agent.pausedByManager
                        ? "bg-amber-50 text-amber-800 hover:bg-amber-100"
                        : "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    }`}
                  >
                    {agent.pausedByManager ? "Allow in Pool" : "Pause Agent"}
                  </button>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    patchAgent(
                      { approvalStatus: "LEFT" },
                      `${agent.name} marked as Left.`
                    )
                  }
                  className="rounded-lg border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-200"
                >
                  Mark Left
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={saving}
                title="Approve and activate account"
                onClick={() =>
                  patchAgent(
                    { approvalStatus: "APPROVED" },
                    `${agent.name} approved and activated.`
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <UserCheck className="h-3.5 w-3.5" /> Approve
              </button>
            )}
            {agent._count.assignedLeads === 0 &&
              agent._count.submittedOrders === 0 && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleDelete}
                  title="Delete account"
                  className="rounded-lg border border-rose-200 p-2 text-rose-600 hover:bg-rose-50"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
          </div>
        )}
      </div>

      {toast && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm font-medium ${
            toast.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          {toast.text}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {user.role === "ADMIN" && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await patchAgent(
                {
                  name: nameInput.trim(),
                  ...(agent.role !== "ADMIN" ? { role: roleInput } : {}),
                },
                "Profile updated."
              );
            }}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h2 className="text-base font-bold text-slate-900">
              Profile &amp; Role
            </h2>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Full Name
              </label>
              <input
                type="text"
                required
                minLength={2}
                value={nameInput}
                onChange={(e) => setNameInput(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </div>
            {agent.role !== "ADMIN" && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Role
                </label>
                <select
                  value={roleInput}
                  onChange={(e) => setRoleInput(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-indigo-500"
                >
                  <option value="AGENT">Calling Agent</option>
                  <option value="CONFIRMATION_EXECUTIVE">
                    Confirmation Executive
                  </option>
                  <option value="DISPATCH_EXECUTIVE">Dispatch Executive</option>
                  <option value="LOGISTICS_EXECUTIVE">
                    Logistics Executive
                  </option>
                  <option value="TEAM_LEAD">Team Lead (View Only)</option>
                </select>
              </div>
            )}
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" /> Save Profile
            </button>
          </form>
        )}

        {agent.role === "AGENT" && (
          <form
            onSubmit={handleSaveTargets}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h2 className="text-base font-bold text-slate-900">
              Target Limits
            </h2>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              Leads Allowed (leave blank for no limit)
            </label>
            <input
              type="number"
              min={0}
              value={leadsAllowed}
              onChange={(e) => setLeadsAllowed(e.target.value)}
              placeholder="No limit"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Daily Target (₹)
              </label>
              <input
                type="number"
                min={0}
                step="100"
                value={dailyTarget}
                onChange={(e) => setDailyTarget(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Monthly Target (₹)
              </label>
              <input
                type="number"
                min={0}
                step="500"
                value={monthlyTarget}
                onChange={(e) => setMonthlyTarget(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> Save Targets
          </button>
        </form>
        )}

          <form
            onSubmit={handleResetPassword}
            className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
          >
            <h2 className="flex items-center gap-2 text-base font-bold text-slate-900">
              <KeyRound className="h-4 w-4 text-indigo-600" />
              Reset Password
            </h2>
            <div className="flex gap-2">
              <input
                type="password"
                minLength={6}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="New password (6+ chars)"
                className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
              >
                Set Password
              </button>
            </div>
          </form>

          {agent.role === "AGENT" && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="text-base font-bold text-slate-900">
                Reassign Open Leads
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Move all open leads (not Converted, Lost, or Closed) from{" "}
                {agent.name} to another active agent or back to the Round-Robin
                pool.
              </p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
                <select
                  value={reassignTarget}
                  onChange={(e) => setReassignTarget(e.target.value)}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-500"
                >
                  <option value="">Unassign back to Round-Robin Pool</option>
                  {otherAgents.map((other) => (
                    <option key={other.id} value={other.id}>
                      Assign to {other.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    patchAgent(
                      {
                        reassignOpenLeadsTo:
                          reassignTarget === "" ? null : reassignTarget,
                      },
                      reassignTarget === ""
                        ? "Open leads unassigned back to the pool."
                        : "Open leads reassigned."
                    )
                  }
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  Reassign Open Leads
                </button>
              </div>
            </div>
          )}
      </div>

      {agent.role === "AGENT" && (
        <div className="grid gap-6 lg:grid-cols-2">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-100 px-5 py-3">
            <h2 className="text-sm font-bold text-slate-900">
              Recent Leads ({agent.recentLeads?.length ?? 0})
            </h2>
          </div>
          {!agent.recentLeads || agent.recentLeads.length === 0 ? (
            <div className="p-5 text-xs text-slate-500">No leads assigned.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {agent.recentLeads.map((lead) => (
                <div
                  key={lead.id}
                  className="flex items-center justify-between px-5 py-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900">
                      {lead.name}
                    </div>
                    <div className="text-slate-500">{lead.phone ?? "No phone"}</div>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                    {lead.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="border-b border-slate-100 px-5 py-3">
            <h2 className="text-sm font-bold text-slate-900">
              Recent Orders ({agent.recentOrders?.length ?? 0})
            </h2>
          </div>
          {!agent.recentOrders || agent.recentOrders.length === 0 ? (
            <div className="p-5 text-xs text-slate-500">
              No orders submitted.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {agent.recentOrders.map((order) => (
                <div
                  key={order.id}
                  className="flex items-center justify-between px-5 py-3 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900">
                      {order.productName}
                    </div>
                    <div className="text-slate-500">
                      {order.id.slice(0, 8)} • ₹
                      {order.totalAmount.toLocaleString("en-IN")}
                    </div>
                  </div>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                    {order.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      )}
    </div>
  );
}

export default function AgentProfilePage() {
  return <AppShell>{(user) => <AgentProfileContent user={user} />}</AppShell>;
}
