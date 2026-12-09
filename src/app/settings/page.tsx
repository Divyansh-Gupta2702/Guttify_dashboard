"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  Globe,
  KeyRound,
  Link2,
  Mail,
  MapPin,
  RefreshCw,
  Trash2,
  UserCheck,
  UserPlus,
  XCircle,
} from "lucide-react";
import { AppShell, ClientUser } from "@/components/AppShell";

interface GmailStatus {
  oauthConfigured: boolean;
  connected: boolean;
  source?: "ENV" | "SETTINGS" | null;
  authMethod: "IMAP" | "OAUTH2" | null;
  emailAddress: string | null;
  searchQuery: string;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  lastSyncedAt: string | null;
  syncLogs: Array<{
    id: string;
    triggeredBy: string;
    messagesScanned: number;
    leadsCreated: number;
    duplicatesSkipped: number;
    errors: string | null;
    createdAt: string;
  }>;
}

interface AgentRow {
  id: string;
  name: string;
  email: string | null;
  registeredIp: string | null;
  lastLoginIp: string | null;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED";
  isActive: boolean;
  pausedByManager?: boolean;
  isOnline?: boolean;
  leadsAllowed: number | null;
  dailyTargetAmount: number;
  monthlyTargetAmount: number;
  hasPendingPasswordReset?: boolean;
  passwordResetRequestedAt?: string | null;
  _count: { assignedLeads: number; submittedOrders: number };
}

function SettingsContent({ user }: { user: ClientUser }) {
  const [gmail, setGmail] = useState<GmailStatus | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(true);
  const [autoSyncInterval, setAutoSyncInterval] = useState(2);
  const [connectionTab, setConnectionTab] = useState<"IMAP" | "OAUTH2">("IMAP");
  const [imapEmail, setImapEmail] = useState("");
  const [imapPassword, setImapPassword] = useState("");
  const [showPass, setShowPass] = useState(false);

  const [agents, setAgents] = useState<AgentRow[]>([]);
  const [staffUsers, setStaffUsers] = useState<
    Array<{
      id: string;
      name: string;
      email: string | null;
      role: string;
      isActive: boolean;
      createdAt: string;
    }>
  >([]);
  const [staffName, setStaffName] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffPassword, setStaffPassword] = useState("");
  const [staffRole] = useState<"TEAM_LEAD">("TEAM_LEAD");
  const [toast, setToast] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);

  // New agent form
  const [agentName, setAgentName] = useState("");
  const [agentIp, setAgentIp] = useState("");
  const [agentPassword, setAgentPassword] = useState("");
  const [agentLeadsAllowed, setAgentLeadsAllowed] = useState("");
  const [agentDailyTarget, setAgentDailyTarget] = useState("5000");
  const [agentMonthlyTarget, setAgentMonthlyTarget] = useState("150000");

  // Inline password reset state
  const [resettingAgentId, setResettingAgentId] = useState<string | null>(null);
  const [resetAgentPassword, setResetAgentPassword] = useState("");

  // Inline agent edits: { [agentId]: { leadsAllowed: string; dailyTarget: string; monthlyTarget: string } }
  const [agentEdits, setAgentEdits] = useState<
    Record<string, { leadsAllowed: string; dailyTarget: string; monthlyTarget: string }>
  >({});
  const [serverPrivateIps, setServerPrivateIps] = useState<string[]>([]);
  const [inDockerContainer, setInDockerContainer] = useState(false);

  // Shiprocket pincode validation config
  const [srConnected, setSrConnected] = useState(false);
  const [srSource, setSrSource] = useState<"ENV" | "SETTINGS" | null>(null);
  const [srEmail, setSrEmail] = useState("");
  const [srPassword, setSrPassword] = useState("");
  const [srPickup, setSrPickup] = useState("110030");

  const loadAll = useCallback(async () => {
    const [gRes, aRes, uRes, ipRes, srRes] = await Promise.all([
      fetch("/api/gmail/status"),
      fetch("/api/agents"),
      fetch("/api/users"),
      fetch("/api/auth/my-ip"),
      fetch("/api/shiprocket/config"),
    ]);
    if (uRes.ok) {
      const uJson = await uRes.json();
      setStaffUsers(uJson.users ?? []);
    }
    if (srRes.ok) {
      const srJson = await srRes.json();
      setSrConnected(Boolean(srJson.connected));
      setSrSource(srJson.source ?? null);
      if (srJson.email) setSrEmail((prev) => prev || srJson.email);
      if (srJson.pickupPostcode) setSrPickup(srJson.pickupPostcode);
    }
    if (ipRes.ok) {
      const ipJson = await ipRes.json();
      setServerPrivateIps(ipJson.serverPrivateIps ?? []);
      setInDockerContainer(Boolean(ipJson.inDockerContainer));
    }
    if (gRes.ok) {
      const gJson = (await gRes.json()) as GmailStatus;
      setGmail(gJson);
      setSearchQuery(gJson.searchQuery);
      setAutoSyncEnabled(gJson.autoSyncEnabled ?? true);
      setAutoSyncInterval(gJson.autoSyncIntervalMinutes ?? 2);
      if (gJson.emailAddress) {
        setImapEmail((prev) => prev || gJson.emailAddress || "");
      }
    }
    if (aRes.ok) {
      const aJson = await aRes.json();
      const list = aJson.agents as AgentRow[];
      setAgents(list);
      const draft: Record<string, { leadsAllowed: string; dailyTarget: string; monthlyTarget: string }> = {};
      for (const ag of list) {
        draft[ag.id] = {
          leadsAllowed: ag.leadsAllowed === null ? "" : String(ag.leadsAllowed),
          dailyTarget: String(ag.dailyTargetAmount ?? 5000),
          monthlyTarget: String(ag.monthlyTargetAmount ?? 150000),
        };
      }
      setAgentEdits(draft);
    }
  }, []);

  useEffect(() => {
    if (user.role !== "ADMIN") return;
    loadAll();
    const timer = window.setInterval(async () => {
      const res = await fetch("/api/agents").catch(() => null);
      if (!res?.ok) return;
      const aJson = await res.json().catch(() => null);
      if (aJson?.agents) {
        setAgents(aJson.agents as AgentRow[]);
      }
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [user.role, loadAll]);

  if (user.role !== "ADMIN") {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm font-medium text-amber-800">
        Only Managers can configure Gmail scraping and agent rosters.
      </div>
    );
  }

  async function handleConnectImap(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch("/api/gmail/imap", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          emailAddress: imapEmail,
          appPassword: imapPassword,
          searchQuery,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error || "Failed to connect via IMAP.",
        });
      } else {
        setImapPassword("");
        setToast({
          type: "success",
          text: `Connected to ${json.emailAddress} via Gmail IMAP! Click "Scrape Gmail Now" to pull leads.`,
        });
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleConnectOAuth() {
    const res = await fetch("/api/gmail/auth-url");
    const json = await res.json();
    if (!json.configured || !json.url) {
      setToast({
        type: "error",
        text:
          json.message ||
          "Google OAuth2 Client ID (.apps.googleusercontent.com) is not set in .env.",
      });
      return;
    }
    window.location.href = json.url;
  }

  async function handleSaveQuery(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/gmail/status", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        searchQuery,
        autoSyncEnabled,
        autoSyncIntervalMinutes: autoSyncInterval,
      }),
    });
    if (res.ok) {
      setToast({
        type: "success",
        text: "Gmail search query and auto-sync schedule updated.",
      });
      await loadAll();
    } else {
      const json = await res.json().catch(() => ({}));
      setToast({
        type: "error",
        text: json.error || "Failed to update Gmail settings.",
      });
    }
  }

  async function handleSyncNow() {
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch("/api/gmail/sync", { method: "POST" });
      const json = await res.json();
      if (!res.ok) {
        setToast({ type: "error", text: json.error || "Gmail sync failed." });
      } else {
        setToast({
          type: "success",
          text: `Scanned ${json.messagesScanned} emails, created ${json.leadsCreated} new leads (${json.duplicatesSkipped} duplicates skipped).`,
        });
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleConnectShiprocket(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setToast(null);
    try {
      const res = await fetch("/api/shiprocket/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: srEmail,
          password: srPassword,
          pickupPostcode: srPickup,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast({
          type: "error",
          text: json.error || "Shiprocket authentication failed.",
        });
      } else {
        setSrPassword("");
        setToast({
          type: "success",
          text: `Shiprocket connected (${json.email}) for delivery pincode validation!`,
        });
        await loadAll();
      }
    } finally {
      setBusy(false);
    }
  }

  async function handleDisconnectShiprocket() {
    await fetch("/api/shiprocket/config", { method: "DELETE" });
    setSrConnected(false);
    setToast({ type: "success", text: "Shiprocket disconnected." });
    await loadAll();
  }

  async function handleDisconnect() {
    await fetch("/api/gmail/status", { method: "DELETE" });
    setToast({ type: "success", text: "Gmail disconnected." });
    await loadAll();
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: staffName,
        email: staffEmail,
        password: staffPassword,
        role: staffRole,
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setToast({ type: "error", text: json.error || "Failed to create account" });
      return;
    }
    setStaffName("");
    setStaffEmail("");
    setStaffPassword("");
    setToast({ type: "success", text: json.message || "Staff account created." });
    await loadAll();
  }

  async function handleToggleStaffActive(staffId: string, currentActive: boolean) {
    const res = await fetch(`/api/users/${staffId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: !currentActive }),
    });
    const json = await res.json();
    if (!res.ok) {
      setToast({ type: "error", text: json.error || "Failed to update account" });
      return;
    }
    setToast({
      type: "success",
      text: `Account ${!currentActive ? "activated" : "deactivated"}.`,
    });
    await loadAll();
  }

  async function handleCreateAgent(e: React.FormEvent) {
    e.preventDefault();
    const res = await fetch("/api/agents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: agentName.trim() || undefined,
        registeredIp: agentIp,
        password: agentPassword,
        leadsAllowed:
          agentLeadsAllowed.trim() === "" ? null : Number(agentLeadsAllowed),
        dailyTargetAmount:
          agentDailyTarget.trim() === "" ? 5000 : Number(agentDailyTarget),
        monthlyTargetAmount:
          agentMonthlyTarget.trim() === "" ? 150000 : Number(agentMonthlyTarget),
      }),
    });
    const json = await res.json();
    if (!res.ok) {
      setToast({ type: "error", text: json.error || "Failed to add agent" });
      return;
    }
    setAgentName("");
    setAgentIp("");
    setAgentPassword("");
    setAgentLeadsAllowed("");
    setAgentDailyTarget("5000");
    setAgentMonthlyTarget("150000");
    setToast({
      type: "success",
      text:
        json.assignedUnassignedCount > 0
          ? `Added calling agent ${json.agent.name} and assigned ${json.assignedUnassignedCount} unassigned lead(s).`
          : `Added calling agent ${json.agent.name} to Round-Robin pool.`,
    });
    await loadAll();
  }

  async function handleSaveAgentLimits(agent: AgentRow) {
    const draft = agentEdits[agent.id];
    if (!draft) return;
    const leadsAllowed =
      draft.leadsAllowed.trim() === "" ? null : Number(draft.leadsAllowed);
    const dailyTargetAmount =
      draft.dailyTarget.trim() === "" ? 0 : Number(draft.dailyTarget);
    const monthlyTargetAmount =
      draft.monthlyTarget.trim() === "" ? 0 : Number(draft.monthlyTarget);

    if (leadsAllowed !== null && (!Number.isInteger(leadsAllowed) || leadsAllowed < 0)) {
      setToast({
        type: "error",
        text: "Leads allowed must be a whole number (0 or higher), or blank (no leads assigned).",
      });
      return;
    }
    if (
      !Number.isFinite(dailyTargetAmount) ||
      dailyTargetAmount < 0 ||
      !Number.isFinite(monthlyTargetAmount) ||
      monthlyTargetAmount < 0
    ) {
      setToast({ type: "error", text: "Daily target must be 0 or higher." });
      return;
    }

    const res = await fetch(`/api/agents/${agent.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ leadsAllowed, dailyTargetAmount, monthlyTargetAmount }),
    });
    if (res.ok) {
      const json = await res.json();
      setToast({
        type: "success",
        text:
          json.assignedUnassignedCount > 0
            ? `Updated limits for ${agent.name} and assigned ${json.assignedUnassignedCount} unassigned lead(s).`
            : `Updated limits & daily target for ${agent.name}.`,
      });
      await loadAll();
    } else {
      const json = await res.json().catch(() => ({}));
      setToast({
        type: "error",
        text: json.error || `Failed to update limits for ${agent.name}.`,
      });
    }
  }

  async function handleToggleAgent(agent: AgentRow) {
    const nextIsActive = agent.pausedByManager ? true : false;
    const res = await fetch(`/api/agents/${agent.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ isActive: nextIsActive }),
    });
    if (res.ok) {
      const json = await res.json();
      if (!nextIsActive) {
        setToast({
          type: "success",
          text: `Paused ${agent.name}. Only a Manager can allow them back into the leads pool.`,
        });
      } else if (json.assignedUnassignedCount > 0) {
        setToast({
          type: "success",
          text: `Allowed ${agent.name} in the leads pool and assigned ${json.assignedUnassignedCount} unassigned lead(s).`,
        });
      } else if (json.agent?.isActive) {
        setToast({
          type: "success",
          text: `Allowed ${agent.name} in the leads pool (currently online & active).`,
        });
      } else {
        setToast({
          type: "success",
          text: `Allowed ${agent.name} in the leads pool. They will become active automatically when they come online.`,
        });
      }
      await loadAll();
    } else {
      const json = await res.json().catch(() => ({}));
      setToast({
        type: "error",
        text: json.error || `Failed to update ${agent.name}.`,
      });
    }
  }

  async function handleApproval(
    agent: AgentRow,
    approvalStatus: "APPROVED" | "REJECTED"
  ) {
    const res = await fetch(`/api/agents/${agent.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ approvalStatus }),
    });
    if (res.ok) {
      const json = await res.json();
      setToast({
        type: "success",
        text:
          approvalStatus === "APPROVED"
            ? json.assignedUnassignedCount > 0
              ? `Approved ${agent.name} and assigned ${json.assignedUnassignedCount} unassigned lead(s).`
              : `Approved ${agent.name} (${agent.registeredIp ?? agent.email}) and added to Round-Robin pool.`
            : `Declined registration for ${agent.name}.`,
      });
      await loadAll();
    } else {
      const json = await res.json().catch(() => ({}));
      setToast({
        type: "error",
        text: json.error || `Failed to update approval for ${agent.name}.`,
      });
    }
  }

  async function handlePasswordResetDecision(
    agent: AgentRow,
    action: "APPROVE" | "DECLINE"
  ) {
    const res = await fetch(`/api/agents/${agent.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ passwordResetAction: action }),
    });
    const json = await res.json();
    if (!res.ok) {
      setToast({
        type: "error",
        text: json.error || "Failed to process password reset.",
      });
      return;
    }
    setToast({
      type: "success",
      text:
        action === "APPROVE"
          ? `Approved new password for ${agent.name} (${agent.registeredIp ?? agent.email}).`
          : `Declined password reset request for ${agent.name}.`,
    });
    await loadAll();
  }

  async function handleDirectResetAgentPassword(agent: AgentRow) {
    if (resetAgentPassword.length < 6) {
      setToast({
        type: "error",
        text: "New password must be at least 6 characters.",
      });
      return;
    }
    const res = await fetch(`/api/agents/${agent.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password: resetAgentPassword }),
    });
    const json = await res.json();
    if (!res.ok) {
      setToast({
        type: "error",
        text: json.error || "Failed to reset password.",
      });
      return;
    }
    setResettingAgentId(null);
    setResetAgentPassword("");
    setToast({
      type: "success",
      text: `Updated password for ${agent.name}.`,
    });
    await loadAll();
  }

  async function handleDeleteAgent(agent: AgentRow) {
    const res = await fetch(`/api/agents/${agent.id}`, { method: "DELETE" });
    const json = await res.json();
    if (!res.ok) {
      setToast({ type: "error", text: json.error || "Cannot remove agent" });
      return;
    }
    setToast({ type: "success", text: `Removed ${agent.name}.` });
    await loadAll();
  }

  const pendingAgents = agents.filter((a) => a.approvalStatus === "PENDING");
  const pendingPasswordResets = agents.filter(
    (a) => a.hasPendingPasswordReset
  );
  const rosterAgents = agents.filter((a) => a.approvalStatus !== "PENDING");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          Gmail Scraper &amp; Agents
        </h1>
        <p className="mt-0.5 text-sm text-slate-500">
          Connect your Gmail inbox via App Password (IMAP) or OAuth2, and manage active round-robin agents.
        </p>
      </div>

      {toast && (
        <div
          className={`flex items-center justify-between rounded-xl border px-4 py-3 text-xs font-medium ${
            toast.type === "success"
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-rose-200 bg-rose-50 text-rose-800"
          }`}
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {toast.text}
          </span>
          <button onClick={() => setToast(null)} className="ml-4 underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Gmail Connection Card */}
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
                <Mail className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Gmail Inbox Connection
                </h2>
                <p className="text-xs text-slate-500">
                  {gmail?.connected
                    ? `Connected as ${gmail.emailAddress} (${gmail.authMethod})`
                    : "Choose IMAP (App Password) or Google OAuth2"}
                </p>
              </div>
            </div>

            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                gmail?.connected
                  ? "bg-emerald-50 text-emerald-700"
                  : "bg-slate-100 text-slate-600"
              }`}
            >
              {gmail?.connected
                ? gmail.source === "ENV"
                  ? "Connected via .env"
                  : "Connected"
                : "Disconnected"}
            </span>
          </div>

          {/* Method Tabs */}
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
            <button
              type="button"
              onClick={() => setConnectionTab("IMAP")}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                connectionTab === "IMAP"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              IMAP (Email + App Password)
            </button>
            <button
              type="button"
              onClick={() => setConnectionTab("OAUTH2")}
              className={`rounded-md px-3 py-1 text-xs font-semibold transition ${
                connectionTab === "OAUTH2"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Google OAuth 2.0
            </button>
          </div>

          {connectionTab === "IMAP" ? (
            <form onSubmit={handleConnectImap} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Gmail Address
                </label>
                <input
                  type="email"
                  required
                  value={imapEmail}
                  onChange={(e) => setImapEmail(e.target.value)}
                  placeholder="you@gmail.com"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  16-Character Gmail App Password
                </label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-2.5 left-3 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type={showPass ? "text" : "password"}
                    required
                    value={imapPassword}
                    onChange={(e) => setImapPassword(e.target.value)}
                    placeholder="xxxx xxxx xxxx xxxx"
                    className="w-full rounded-lg border border-slate-200 py-2 pr-9 pl-8 text-xs outline-none focus:border-indigo-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPass((v) => !v)}
                    className="absolute top-2 right-2.5 text-slate-400 hover:text-slate-600"
                  >
                    {showPass ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  Connects securely to imap.gmail.com:993 (TLS). Enable IMAP in Gmail settings and generate an App Password under Google Account → Security.
                </p>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                <Link2 className="h-3.5 w-3.5" />
                {busy ? "Verifying..." : "Verify & Connect Gmail (IMAP)"}
              </button>
            </form>
          ) : (
            <div className="space-y-3 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs text-slate-600">
              <p>
                {gmail?.oauthConfigured
                  ? "Google Cloud OAuth2 credentials detected in .env."
                  : "Requires a Google Cloud OAuth2 Client ID (.apps.googleusercontent.com) and Client Secret in .env."}
              </p>
              <button
                type="button"
                onClick={handleConnectOAuth}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                <Link2 className="h-3.5 w-3.5" />
                Connect with Google OAuth2
              </button>
            </div>
          )}

          {/* Shared Search Query, Auto-Sync Schedule & Sync Actions */}
          <form
            onSubmit={handleSaveQuery}
            className="space-y-3 border-t border-slate-100 pt-3"
          >
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Gmail Search Filter Query
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Save Settings
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 px-3 py-2 text-xs">
              <label className="inline-flex items-center gap-2 font-semibold text-slate-700">
                <input
                  type="checkbox"
                  checked={autoSyncEnabled}
                  onChange={(e) => setAutoSyncEnabled(e.target.checked)}
                  className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                />
                Background Auto-Sync (up to 200 emails/run)
              </label>
              <select
                value={autoSyncInterval}
                onChange={(e) => setAutoSyncInterval(Number(e.target.value))}
                disabled={!autoSyncEnabled}
                className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 disabled:opacity-50"
              >
                <option value={1}>Every 1 min</option>
                <option value={2}>Every 2 min</option>
                <option value={5}>Every 5 min</option>
                <option value={10}>Every 10 min</option>
              </select>
            </div>
          </form>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={handleSyncNow}
              disabled={busy || !gmail?.connected}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
              Scrape Gmail Now
            </button>
            {gmail?.connected && (
              <button
                onClick={handleDisconnect}
                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
              >
                <Trash2 className="h-3.5 w-3.5" /> Disconnect
              </button>
            )}
          </div>

          {gmail?.lastSyncedAt && (
            <div className="text-[11px] text-slate-400">
              Last synced: {new Date(gmail.lastSyncedAt).toLocaleString()}
            </div>
          )}
      </div>

      {/* Shiprocket Pincode Validation Card */}
      <form
        onSubmit={handleConnectShiprocket}
        className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg bg-indigo-50 p-2 text-indigo-600">
              <MapPin className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Shiprocket Pincode Validation
              </h2>
              <p className="text-xs text-slate-500">
                Uses your Shiprocket API User credentials to verify delivery pincodes when agents place or edit orders.
              </p>
            </div>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              srConnected
                ? "bg-emerald-50 text-emerald-700"
                : "bg-slate-100 text-slate-600"
            }`}
          >
            {srConnected
              ? srSource === "ENV"
                ? "Connected via .env"
                : "Connected"
              : "Not Connected"}
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Shiprocket API Email
            </label>
            <input
              type="email"
              required
              value={srEmail}
              onChange={(e) => setSrEmail(e.target.value)}
              placeholder="api-user@company.com"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Shiprocket API Password
            </label>
            <input
              type="password"
              required
              value={srPassword}
              onChange={(e) => setSrPassword(e.target.value)}
              placeholder="API user password"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-indigo-500"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Warehouse Pickup Pincode
            </label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              required
              value={srPickup}
              onChange={(e) =>
                setSrPickup(e.target.value.replace(/\D/g, "").slice(0, 6))
              }
              placeholder="110030"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs outline-none focus:border-indigo-500"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            <Link2 className="h-3.5 w-3.5" />
            {srConnected ? "Update Shiprocket Credentials" : "Verify & Connect Shiprocket"}
          </button>
          {srConnected && (
            <button
              type="button"
              onClick={handleDisconnectShiprocket}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50"
            >
              <Trash2 className="h-3.5 w-3.5" /> Disconnect
            </button>
          )}
        </div>
      </form>

      {/* Pending IP Password Resets */}
      {pendingPasswordResets.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-indigo-200 bg-indigo-50/60 shadow-xs">
          <div className="flex items-center gap-2 border-b border-indigo-200/80 px-5 py-3.5">
            <KeyRound className="h-4 w-4 text-indigo-700" />
            <h2 className="text-sm font-bold text-indigo-950">
              Pending Password Reset Requests ({pendingPasswordResets.length})
            </h2>
          </div>
          <div className="divide-y divide-indigo-200/60">
            {pendingPasswordResets.map((agent) => (
              <div
                key={agent.id}
                className="flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    {agent.name}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                      <Globe className="h-3 w-3" />
                      {agent.registeredIp || "Unknown IP"}
                    </span>
                    <span>
                      Requested{" "}
                      {agent.passwordResetRequestedAt
                        ? new Date(
                            agent.passwordResetRequestedAt
                          ).toLocaleString()
                        : "recently"}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() =>
                      handlePasswordResetDecision(agent, "APPROVE")
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <UserCheck className="h-3.5 w-3.5" /> Approve Password Reset
                  </button>
                  <button
                    onClick={() =>
                      handlePasswordResetDecision(agent, "DECLINE")
                    }
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Pending IP Agent Approvals */}
      {pendingAgents.length > 0 && (
        <div className="overflow-hidden rounded-xl border border-amber-200 bg-amber-50/60 shadow-xs">
          <div className="flex items-center gap-2 border-b border-amber-200/80 px-5 py-3.5">
            <Clock className="h-4 w-4 text-amber-700" />
            <h2 className="text-sm font-bold text-amber-950">
              Pending Agent Approvals ({pendingAgents.length})
            </h2>
          </div>
          <div className="divide-y divide-amber-200/60">
            {pendingAgents.map((agent) => (
              <div
                key={agent.id}
                className="flex flex-col justify-between gap-3 px-5 py-3.5 sm:flex-row sm:items-center"
              >
                <div>
                  <div className="text-sm font-semibold text-slate-900">
                    {agent.name}
                  </div>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1 rounded bg-white px-2 py-0.5 font-mono text-[11px] font-semibold text-indigo-700">
                      <Globe className="h-3 w-3" />
                      {agent.registeredIp || "Unknown IP"}
                    </span>
                    <span>Awaiting Manager approval</span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    onClick={() => handleApproval(agent, "APPROVED")}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                  >
                    <UserCheck className="h-3.5 w-3.5" /> Approve &amp; Activate
                  </button>
                  <button
                    onClick={() => handleApproval(agent, "REJECTED")}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    <XCircle className="h-3.5 w-3.5" /> Decline
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Team Leads & Dispatch Managers */}
      <div className="grid gap-6 lg:grid-cols-3">
        <form
          onSubmit={handleCreateStaff}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">
              Add Team Lead (TL)
            </h2>
          </div>
          <input
            type="text"
            required
            value={staffName}
            onChange={(e) => setStaffName(e.target.value)}
            placeholder="Full Name"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
          <input
            type="email"
            required
            value={staffEmail}
            onChange={(e) => setStaffEmail(e.target.value)}
            placeholder="Email address (for sign-in)"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
          <input
            type="password"
            required
            minLength={6}
            value={staffPassword}
            onChange={(e) => setStaffPassword(e.target.value)}
            placeholder="Password (min 6 chars)"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
          <button
            type="submit"
            className="w-full rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Create Account
          </button>
        </form>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <h2 className="mb-3 text-base font-bold text-slate-900">
            Team Leads ({staffUsers.length})
          </h2>
          {staffUsers.length === 0 ? (
            <p className="text-sm text-slate-500">
              No Team Lead accounts created yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {staffUsers.map((su) => (
                <div
                  key={su.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-2.5"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">
                        {su.name}
                      </span>
                      <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                        Team Lead
                      </span>
                      {!su.isActive && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">
                          Inactive
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-500">{su.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleToggleStaffActive(su.id, su.isActive)}
                    className={`rounded-lg border px-3 py-1 text-xs font-semibold ${
                      su.isActive
                        ? "border-slate-200 text-slate-700 hover:bg-slate-50"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    }`}
                  >
                    {su.isActive ? "Deactivate" : "Activate"}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Calling Agent Roster */}
      <div className="grid gap-6 lg:grid-cols-3">
        <form
          onSubmit={handleCreateAgent}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 shadow-xs"
        >
          <div className="flex items-center gap-2">
            <UserPlus className="h-4 w-4 text-indigo-600" />
            <h2 className="text-base font-bold text-slate-900">
              Add Calling Agent
            </h2>
          </div>
          <input
            type="text"
            required
            value={agentIp}
            onChange={(e) => setAgentIp(e.target.value)}
            placeholder="Private IP (e.g. 192.168.1.25)"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm outline-none focus:border-indigo-500"
          />
          <input
            type="password"
            required
            minLength={6}
            value={agentPassword}
            onChange={(e) => setAgentPassword(e.target.value)}
            placeholder="Initial Password (min 6 chars)"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
          <input
            type="text"
            value={agentName}
            onChange={(e) => setAgentName(e.target.value)}
            required
            minLength={2}
            placeholder="Agent Name"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
          />
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Leads Allowed
              </label>
              <input
                type="number"
                min={0}
                value={agentLeadsAllowed}
                onChange={(e) => setAgentLeadsAllowed(e.target.value)}
                placeholder="e.g. 20 (required)"
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Daily Target (₹)
              </label>
              <input
                type="number"
                min={0}
                step="100"
                value={agentDailyTarget}
                onChange={(e) => setAgentDailyTarget(e.target.value)}
                placeholder="5000"
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                Monthly Target (₹)
              </label>
              <input
                type="number"
                min={0}
                step="500"
                value={agentMonthlyTarget}
                onChange={(e) => setAgentMonthlyTarget(e.target.value)}
                placeholder="150000"
                className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs outline-none focus:border-indigo-500"
              />
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            Leads are only assigned once a Leads Allowed limit (&gt; 0) is set.
          </p>
          <button
            type="submit"
            className="w-full rounded-lg bg-indigo-600 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Add to Round-Robin Pool
          </button>
        </form>

        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs lg:col-span-2">
          <div className="flex flex-col gap-1 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-base font-bold text-slate-900">
              Active Round-Robin Agents
            </h2>
            {serverPrivateIps.length > 0 ? (
              <div className="text-xs text-slate-500">
                Private IP Signup URL:{" "}
                <a
                  href={`http://${serverPrivateIps[0]}:${
                    typeof window !== "undefined" && window.location.port
                      ? window.location.port
                      : "3000"
                  }/login`}
                  target="_blank"
                  rel="noreferrer"
                  className="rounded bg-indigo-50 px-2 py-0.5 font-mono font-semibold text-indigo-700 hover:underline"
                >
                  http://{serverPrivateIps[0]}:
                  {typeof window !== "undefined" && window.location.port
                    ? window.location.port
                    : "3000"}
                  /login
                </a>
              </div>
            ) : (
              inDockerContainer && (
                <div className="text-xs text-amber-700">
                  Private IP Signup URL: Set{" "}
                  <code className="rounded bg-amber-50 px-1 py-0.5 font-mono font-semibold">
                    HOST_LAN_IP
                  </code>{" "}
                  in <code className="font-mono">.env</code> or open CRM via your host LAN IP
                </div>
              )
            )}
          </div>
          <div className="divide-y divide-slate-100">
            {rosterAgents.map((agent) => (
              <div
                key={agent.id}
                className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {agent.name}
                    </span>
                    {agent.approvalStatus === "APPROVED" && (
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                          agent.isOnline
                            ? "bg-emerald-50 text-emerald-700"
                            : "bg-slate-100 text-slate-500"
                        }`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            agent.isOnline ? "bg-emerald-500" : "bg-slate-400"
                          }`}
                        />
                        {agent.isOnline ? "Online" : "Offline"}
                      </span>
                    )}
                    {agent.pausedByManager && agent.approvalStatus === "APPROVED" && (
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                        Paused by Manager
                      </span>
                    )}
                    {agent.approvalStatus === "REJECTED" && (
                      <span className="rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                        Declined
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    {agent.email && <span>{agent.email}</span>}
                    {agent.registeredIp && (
                      <span className="inline-flex items-center gap-1 rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                        <Globe className="h-3 w-3" /> {agent.registeredIp}
                      </span>
                    )}
                    <span>
                      • {agent._count.assignedLeads} leads •{" "}
                      {agent._count.submittedOrders} orders
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] font-medium text-slate-500">
                      Leads Allowed:
                    </label>
                    <input
                      type="number"
                      min={0}
                      placeholder="No limit"
                      value={agentEdits[agent.id]?.leadsAllowed ?? ""}
                      onChange={(e) =>
                        setAgentEdits((prev) => ({
                          ...prev,
                          [agent.id]: {
                            leadsAllowed: e.target.value,
                            dailyTarget:
                              prev[agent.id]?.dailyTarget ??
                              String(agent.dailyTargetAmount ?? 5000),
                            monthlyTarget:
                              prev[agent.id]?.monthlyTarget ??
                              String(agent.monthlyTargetAmount ?? 150000),
                          },
                        }))
                      }
                      className="w-16 rounded-md border border-slate-200 px-2 py-1 text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] font-medium text-slate-500">
                      Daily Target ₹:
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="100"
                      value={agentEdits[agent.id]?.dailyTarget ?? "5000"}
                      onChange={(e) =>
                        setAgentEdits((prev) => ({
                          ...prev,
                          [agent.id]: {
                            leadsAllowed: prev[agent.id]?.leadsAllowed ?? "",
                            dailyTarget: e.target.value,
                            monthlyTarget:
                              prev[agent.id]?.monthlyTarget ??
                              String(agent.monthlyTargetAmount ?? 150000),
                          },
                        }))
                      }
                      className="w-20 rounded-md border border-slate-200 px-2 py-1 text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <label className="text-[11px] font-medium text-slate-500">
                      Monthly Target ₹:
                    </label>
                    <input
                      type="number"
                      min={0}
                      step="500"
                      value={agentEdits[agent.id]?.monthlyTarget ?? "150000"}
                      onChange={(e) =>
                        setAgentEdits((prev) => ({
                          ...prev,
                          [agent.id]: {
                            leadsAllowed: prev[agent.id]?.leadsAllowed ?? "",
                            dailyTarget:
                              prev[agent.id]?.dailyTarget ??
                              String(agent.dailyTargetAmount ?? 5000),
                            monthlyTarget: e.target.value,
                          },
                        }))
                      }
                      className="w-24 rounded-md border border-slate-200 px-2 py-1 text-xs outline-none focus:border-indigo-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSaveAgentLimits(agent)}
                    className="rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                  >
                    Save
                  </button>
                  {resettingAgentId === agent.id ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="password"
                        minLength={6}
                        value={resetAgentPassword}
                        onChange={(e) => setResetAgentPassword(e.target.value)}
                        placeholder="New pass (6+)"
                        className="w-28 rounded-md border border-slate-200 px-2 py-1 text-xs outline-none focus:border-indigo-500"
                      />
                      <button
                        type="button"
                        onClick={() => handleDirectResetAgentPassword(agent)}
                        className="rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
                      >
                        Set
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setResettingAgentId(null);
                          setResetAgentPassword("");
                        }}
                        className="rounded-lg border border-slate-200 px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setResettingAgentId(agent.id);
                        setResetAgentPassword("");
                      }}
                      title="Reset agent password"
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-600 hover:bg-slate-50"
                    >
                      <KeyRound className="h-3 w-3" /> Reset Pass
                    </button>
                  )}
                  {agent.approvalStatus === "APPROVED" ? (
                    <button
                      onClick={() => handleToggleAgent(agent)}
                      title={
                        agent.pausedByManager
                          ? "Allow this agent back into the auto-online leads pool"
                          : "Pause this agent (blocks auto-activation until a Manager allows them)"
                      }
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                        agent.pausedByManager
                          ? "bg-amber-50 text-amber-800 hover:bg-amber-100"
                          : agent.isActive
                          ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                      }`}
                    >
                      {agent.pausedByManager
                        ? "Allow in Pool"
                        : agent.isActive
                        ? "Active in Pool (Pause)"
                        : "Offline (Pause)"}
                    </button>
                  ) : (
                    <button
                      onClick={() => handleApproval(agent, "APPROVED")}
                      className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      Approve
                    </button>
                  )}
                  {agent._count.assignedLeads === 0 &&
                    agent._count.submittedOrders === 0 && (
                      <button
                        onClick={() => handleDeleteAgent(agent)}
                        title="Remove agent"
                        className="rounded-lg border border-slate-200 p-1.5 text-slate-400 hover:border-rose-200 hover:text-rose-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return <AppShell>{(user) => <SettingsContent user={user} />}</AppShell>;
}
