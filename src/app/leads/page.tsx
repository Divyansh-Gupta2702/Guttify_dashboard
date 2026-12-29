"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Mail,
  Pencil,
  Phone,
  PhoneCall,
  Plus,
  RotateCcw,
  Search,
  Send,
  UserPlus,
  X,
} from "lucide-react";
import { AppShell, ClientUser } from "@/components/AppShell";
import { CallbackDateTimePicker } from "@/components/CallbackDateTimePicker";
import { useRealtimeEvents } from "@/lib/use-realtime-events";
import { PlaceOrderForm, PlaceOrderPayload } from "@/components/PlaceOrderForm";
import { LeadStatusBadge, OrderStatusBadge } from "@/components/StatusBadge";
import { LEAD_SOURCES, LEAD_STATUS_LABELS, LEAD_STATUSES } from "@/lib/constants";

interface AgentSummary {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
}

interface LeadListItem {
  id: string;
  source: string;
  name: string;
  phone: string;
  email: string | null;
  campaignName: string | null;
  formName: string | null;
  city: string | null;
  disease: string | null;
  notes: string | null;
  status: string;
  assignedAgentId: string | null;
  assignedAgent: { id: string; name: string; email: string } | null;
  receivedAt: string;
  callbackAt?: string | null;
  repeatLeadsCount?: number;
  order: {
    id: string;
    status: string;
    productName: string;
    quantity: number;
    totalAmount: number;
    trackingNumber?: string | null;
  } | null;
  _count: { callLogs: number };
}

interface LeadDetail extends LeadListItem {
  rawEmailSnippet: string | null;
  repeatHistory?: Array<{
    id: string;
    name: string;
    status: string;
    receivedAt: string;
    order?: {
      id: string;
      status: string;
      productName: string;
      totalAmount: number;
    } | null;
  }>;
  callLogs: Array<{
    id: string;
    outcome: string;
    notes: string | null;
    calledAt: string;
    agent: { id: string; name: string };
  }>;
  order: {
    id: string;
    status: string;
    productName: string;
    quantity: number;
    totalAmount: number;
    shippingAddress: string;
    shippingArea?: string | null;
    shippingCity?: string | null;
    shippingState?: string | null;
    shippingPincode?: string | null;
    paymentMethod?: string | null;
    tokenAmount?: number | null;
    courierName: string | null;
    trackingNumber?: string | null;
    items?: Array<{
      id: string;
      productId?: string | null;
      productName: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
    }>;
  } | null;
}

function LeadsContent({ user }: { user: ClientUser }) {
  const [leads, setLeads] = useState<LeadListItem[]>([]);
  const [agents, setAgents] = useState<AgentSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [sourceFilter, setSourceFilter] = useState("ALL");
  const [callbacksDueOnly, setCallbacksDueOnly] = useState(false);
  const [agentFilter, setAgentFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalLeads, setTotalLeads] = useState(0);

  const [selectedLead, setSelectedLead] = useState<LeadDetail | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);

  // Call update form
  const [callStatus, setCallStatus] = useState("CONTACTED");
  const [leadSource, setLeadSource] = useState("");
  const [callbackAtInput, setCallbackAtInput] = useState("");
  const [callNotes, setCallNotes] = useState("");
  const [savingCall, setSavingCall] = useState(false);

  // Order submission & edit state
  const [showOrderForm, setShowOrderForm] = useState(false);
  const [editingOrder, setEditingOrder] = useState(false);
  const [addingOrderForLead, setAddingOrderForLead] = useState(false);
  const [drawerError, setDrawerError] = useState<string | null>(null);

  // Add lead modal
  const [showAddModal, setShowAddModal] = useState(false);
  const [newName, setNewName] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [newCity, setNewCity] = useState("");
  const [newDisease, setNewDisease] = useState("");
  const [newCampaign, setNewCampaign] = useState("");
  const [newSource, setNewSource] = useState<string>("Incoming");
  const [toast, setToast] = useState<string | null>(null);

  // Manual order modal (for agents including paused agents)
  const [showManualOrderModal, setShowManualOrderModal] = useState(false);
  const [manualLeadName, setManualLeadName] = useState("");
  const [manualLeadPhone, setManualLeadPhone] = useState("");
  const [manualLeadEmail, setManualLeadEmail] = useState("");
  const [manualLeadDisease, setManualLeadDisease] = useState("");
  const [manualLeadSource, setManualLeadSource] = useState<string>("Incoming");
  const [manualOrderError, setManualOrderError] = useState<string | null>(null);
  const [submittingManualOrder, setSubmittingManualOrder] = useState(false);

  const loadLeads = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", "50");
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (sourceFilter !== "ALL") params.set("source", sourceFilter);
      if (callbacksDueOnly) params.set("callbacksDue", "true");
      if (agentFilter) params.set("agentId", agentFilter);
      if (dateFilter) params.set("date", dateFilter);
      if (search.trim()) params.set("search", search.trim());

      const res = await fetch(`/api/leads?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setLeads(json.leads);
        setTotalPages(json.totalPages ?? 1);
        setTotalLeads(json.total ?? json.leads.length);
      }
      if (!silent) setLoading(false);
    },
    [statusFilter, sourceFilter, callbacksDueOnly, agentFilter, dateFilter, search, page]
  );

  useEffect(() => {
    loadLeads();
  }, [loadLeads]);

  useRealtimeEvents(["leads", "orders", "agents"], () => {
    void loadLeads(true);
  });

  useEffect(() => {
    if (user.role === "ADMIN" || user.role === "TEAM_LEAD") {
      fetch("/api/agents").then(async (res) => {
        if (res.ok) {
          const json = await res.json();
          setAgents(
            (json.agents ?? []).filter(
              (a: { role?: string; approvalStatus?: string }) =>
                (!a.role || a.role === "AGENT") &&
                a.approvalStatus === "APPROVED"
            )
          );
        }
      });
    }
  }, [user.role]);

  async function openLead(
    id: string,
    openOrderInitially = false,
    addOrderInitially = false
  ) {
    setSelectedLead(null);
    setDrawerLoading(true);
    setDrawerError(null);
    setShowOrderForm(openOrderInitially);
    setEditingOrder(false);
    setAddingOrderForLead(addOrderInitially);
    try {
      const res = await fetch(`/api/leads/${id}`);
      if (res.ok) {
        const json = await res.json();
        setSelectedLead(json.lead);
        setCallStatus(
          json.lead.status === "ASSIGNED" || json.lead.status === "NEW"
            ? "CONTACTED"
            : json.lead.status
        );
        setLeadSource(json.lead.source || "");
        if (json.lead.callbackAt) {
          const dt = new Date(json.lead.callbackAt);
          const local = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000)
            .toISOString()
            .slice(0, 16);
          setCallbackAtInput(local);
        } else {
          setCallbackAtInput("");
        }
        setCallNotes("");
      } else {
        const json = await res.json().catch(() => ({}));
        setToast(json.error || "Could not load lead details.");
      }
    } finally {
      setDrawerLoading(false);
    }
  }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const openId = params.get("openLead");
    if (openId) {
      void openLead(openId);
    }

    const handleOpenLeadEvent = (e: Event) => {
      const custom = e as CustomEvent<{ leadId?: string }>;
      if (custom.detail?.leadId) {
        void openLead(custom.detail.leadId);
      }
    };
    window.addEventListener("guttify:open-lead", handleOpenLeadEvent);
    async function handlePunchManualOrder(payload: PlaceOrderPayload) {
    setManualOrderError(null);
    if (manualLeadName.trim().length < 1 || !/^\d{10}$/.test(manualLeadPhone.trim())) {
      setManualOrderError(
        "Customer name and a valid 10-digit mobile number are required."
      );
      return;
    }

    setSubmittingManualOrder(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead: {
            name: manualLeadName.trim(),
            phone: manualLeadPhone.trim(),
            email: manualLeadEmail.trim(),
            disease: manualLeadDisease.trim(),
            source: manualLeadSource,
          },
          order: payload,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setManualOrderError(json.error || "Failed to punch manual order.");
        return;
      }

      setShowManualOrderModal(false);
      setManualLeadName("");
      setManualLeadPhone("");
      setManualLeadEmail("");
      setManualLeadDisease("");
      setToast("Manual order punched and sent to manager.");
      await loadLeads();
    } catch {
      setManualOrderError("Network error while punching manual order.");
    } finally {
      setSubmittingManualOrder(false);
    }
  }

  return () => {
      window.removeEventListener("guttify:open-lead", handleOpenLeadEvent);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handleUpdateCallStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedLead) return;
    if (
      callStatus === "CALLBACK_SCHEDULED" &&
      callbackAtInput &&
      typeof Notification !== "undefined" &&
      Notification.permission === "default"
    ) {
      void Notification.requestPermission().catch(() => {});
    }
    setDrawerError(null);
    setSavingCall(true);
    const res = await fetch(`/api/leads/${selectedLead.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: callStatus,
        ...(leadSource ? { source: leadSource } : {}),
        ...(callStatus === "CALLBACK_SCHEDULED"
          ? {
              callbackAt: callbackAtInput
                ? new Date(callbackAtInput).toISOString()
                : null,
            }
          : {}),
        callNotes,
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setSelectedLead(json.lead);
      setCallNotes("");
      setToast("Call status & notes saved.");
      await loadLeads();
    } else {
      setDrawerError(json.error || "Failed to update call status.");
    }
    setSavingCall(false);
  }

  async function handleSubmitOrder(payload: PlaceOrderPayload) {
    if (!selectedLead) return;
    setDrawerError(null);
    setSavingCall(true);
    const isReorder = selectedLead.order?.status === "CANCELLED";
    const isAdditionalOrder = addingOrderForLead;
    const isEdit = Boolean(selectedLead.order) && !isReorder && !isAdditionalOrder;
    const summaryLabel = payload.items
      .map((i) => `${i.productName} ×${i.quantity}`)
      .join(", ");
    const res = await fetch(`/api/leads/${selectedLead.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "ORDER_SUBMITTED",
        ...(leadSource ? { source: leadSource } : {}),
        callNotes:
          callNotes ||
          `${
            isAdditionalOrder
              ? "Additional order placed"
              : isReorder
                ? "Order reordered"
                : isEdit
                  ? "Order details updated"
                  : "Order placed"
          }: ${summaryLabel}`,
        order: payload,
        ...(!isAdditionalOrder && selectedLead.order
          ? { orderId: selectedLead.order.id }
          : {}),
        ...(isAdditionalOrder ? { newOrder: true } : {}),
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setSelectedLead(json.lead);
      setShowOrderForm(false);
      setEditingOrder(false);
      setAddingOrderForLead(false);
      setCallNotes("");
      setToast(
        isAdditionalOrder
          ? "Additional order placed and sent for confirmation!"
          : isReorder
            ? "Order reordered and sent to Manager for confirmation!"
            : isEdit
              ? "Order details updated!"
              : "Order placed and sent to Manager for confirmation & dispatch!"
      );
      await loadLeads();
    } else {
      setDrawerError(json.error || "Failed to place order.");
    }
    setSavingCall(false);
  }

  async function handleReassign(agentId: string) {
    if (!selectedLead) return;
    setDrawerError(null);
    const res = await fetch(`/api/leads/${selectedLead.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        assignedAgentId: agentId || null,
      }),
    });
    const json = await res.json().catch(() => ({}));
    if (res.ok) {
      setSelectedLead(json.lead);
      setToast("Lead reassigned.");
      await loadLeads();
    } else {
      setDrawerError(json.error || "Failed to reassign lead.");
    }
  }

  async function handleCreateManualLead(e: React.FormEvent) {
    e.preventDefault();
    if (!/^\d{10}$/.test(newPhone.trim())) {
      setToast("Mobile number must be exactly 10 digits.");
      return;
    }
    const res = await fetch("/api/leads", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName,
        phone: newPhone,
        email: newEmail,
        city: newCity,
        disease: newDisease,
        campaignName: newCampaign,
        source: newSource,
      }),
    });
    if (res.ok) {
      setShowAddModal(false);
      setNewName("");
      setNewPhone("");
      setNewEmail("");
      setNewCity("");
      setNewDisease("");
      setNewCampaign("");
      setNewSource("Incoming");
      setToast("Lead created and auto-assigned via Round-Robin.");
      await loadLeads();
    } else {
      const json = await res.json().catch(() => ({}));
      setToast(json.error || "Failed to create lead.");
    }
  }

  async function handlePunchManualOrder(payload: PlaceOrderPayload) {
    setManualOrderError(null);
    if (manualLeadName.trim().length < 1 || !/^\d{10}$/.test(manualLeadPhone.trim())) {
      setManualOrderError(
        "Customer name and a valid 10-digit mobile number are required."
      );
      return;
    }

    setSubmittingManualOrder(true);
    try {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead: {
            name: manualLeadName.trim(),
            phone: manualLeadPhone.trim(),
            email: manualLeadEmail.trim(),
            disease: manualLeadDisease.trim(),
            source: manualLeadSource,
          },
          order: payload,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setManualOrderError(json.error || "Failed to punch manual order.");
        return;
      }

      setShowManualOrderModal(false);
      setManualLeadName("");
      setManualLeadPhone("");
      setManualLeadEmail("");
      setManualLeadDisease("");
      setToast("Manual order punched and sent to manager.");
      await loadLeads();
    } catch {
      setManualOrderError("Network error while punching manual order.");
    } finally {
      setSubmittingManualOrder(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {user.role === "AGENT" ? "My Call Queue" : "Leads & Distribution"}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {user.role === "ADMIN"
              ? "All incoming Meta leads from Gmail, assigned to agents via round-robin."
              : user.role === "TEAM_LEAD"
                ? "View all incoming Meta leads, assigned agents, and call outcomes."
                : "Call your assigned leads, log outcomes, and submit confirmed orders to the manager."}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          {(user.role === "AGENT" ||
            user.role === "ADMIN" ||
            user.role === "TEAM_LEAD") && (
            <button
              onClick={() => {
                setManualOrderError(null);
                setShowManualOrderModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" /> Punch Manual Order
            </button>
          )}
          {user.role === "ADMIN" && (
            <button
              onClick={() => setShowAddModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 shadow-xs hover:bg-slate-50"
            >
              <Plus className="h-3.5 w-3.5" /> Add Lead
            </button>
          )}
        </div>
      </div>

      {toast && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4" />
            {toast}
          </span>
          <button onClick={() => setToast(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name, phone, city, or campaign..."
            className="w-full rounded-lg border border-slate-200 py-2 pr-3 pl-9 text-sm outline-none focus:border-indigo-500"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-500"
        >
          <option value="ALL">All Statuses</option>
          {LEAD_STATUSES.map((st) => (
            <option key={st} value={st}>
              {LEAD_STATUS_LABELS[st]}
            </option>
          ))}
        </select>

        {(user.role === "AGENT" || user.role === "ADMIN") && (
          <select
            value={sourceFilter}
            onChange={(e) => {
              setSourceFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Source filter"
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-500"
          >
            <option value="ALL">All Sources</option>
            {LEAD_SOURCES.map((src) => (
              <option key={src} value={src}>
                {src}
              </option>
            ))}
          </select>
        )}

        <button
          type="button"
          onClick={() => {
            setCallbacksDueOnly((v) => !v);
            setPage(1);
          }}
          className={`rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap transition ${
            callbacksDueOnly
              ? "bg-purple-600 text-white"
              : "border border-purple-200 bg-purple-50 text-purple-800 hover:bg-purple-100"
          }`}
        >
          Callbacks Due
        </button>

        {user.role === "ADMIN" && (
          <select
            value={agentFilter}
            onChange={(e) => {
              setAgentFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700 outline-none focus:border-indigo-500"
          >
            <option value="">All Agents</option>
            <option value="UNASSIGNED">Unassigned Only</option>
            {agents.map((ag) => (
              <option key={ag.id} value={ag.id}>
                {ag.name}
              </option>
            ))}
          </select>
        )}
        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={dateFilter}
            onChange={(e) => {
              setDateFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs text-slate-700 outline-none focus:border-indigo-500"
          />
          {dateFilter && (
            <button
              type="button"
              onClick={() => {
                setDateFilter("");
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 px-2 py-2 text-xs text-slate-500 hover:bg-slate-50"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Leads Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-500 uppercase">
              <tr>
                <th className="px-5 py-3">Lead Contact</th>
                <th className="px-4 py-3">City</th>
                <th className="px-4 py-3">Disease</th>
                <th className="px-4 py-3">Campaign / Source</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Assigned Agent</th>
                <th className="px-4 py-3">Lead Status</th>
                <th className="px-4 py-3">Order Status</th>
                <th className="px-5 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {leads.map((lead) => (
                <tr
                  key={lead.id}
                  onClick={() => openLead(lead.id)}
                  className="cursor-pointer transition hover:bg-indigo-50/40"
                >
                  <td className="px-5 py-3.5">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-slate-900">
                      <span>{lead.name}</span>
                      {(lead.repeatLeadsCount ?? 0) > 0 && (
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                          Repeat ({lead.repeatLeadsCount})
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">{lead.phone}</div>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-slate-700">
                    {lead.city ? (
                      lead.city
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td
                    className="max-w-[220px] truncate px-4 py-3.5 text-xs text-slate-700"
                    title={lead.disease ?? undefined}
                  >
                    {lead.disease ? (
                      lead.disease
                    ) : (
                      <span className="text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    <div className="text-xs font-medium text-slate-800">
                      {lead.campaignName || "Direct / General"}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {lead.source}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                    {new Date(lead.receivedAt).toLocaleDateString("en-GB")}
                  </td>
                  <td className="px-4 py-3.5 text-xs font-medium text-slate-700">
                    {lead.assignedAgent?.name ?? (
                      <span className="text-amber-600">Unassigned</span>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    <LeadStatusBadge status={lead.status} />
                    {lead.status === "CALLBACK_SCHEDULED" && lead.callbackAt && (
                      <div className="mt-1 text-[10px] font-medium text-purple-700">
                        {new Date(lead.callbackAt).toLocaleString("en-IN", {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: true,
                        })}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3.5">
                    {lead.order ? (
                      <OrderStatusBadge status={lead.order.status} />
                    ) : (
                      <span className="text-xs text-slate-400">—</span>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {(user.role === "ADMIN" || user.role === "AGENT") &&
                        !lead.order && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              openLead(lead.id, true);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                          >
                            <Send className="h-3 w-3" /> Place Order
                          </button>
                        )}
                      {user.role === "AGENT" && lead.order && (
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openLead(lead.id, false, true);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                        >
                          <Plus className="h-3 w-3" /> Another Order
                        </button>
                      )}
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          openLead(lead.id, false);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <PhoneCall className="h-3.5 w-3.5" />{" "}
                        {user.role === "TEAM_LEAD" ? "View" : "Call / Log"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {!loading && leads.length === 0 && (
                <tr>
                  <td
                    colSpan={9}
                    className="px-5 py-10 text-center text-sm text-slate-500"
                  >
                    No leads match the current filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/70 px-5 py-3 text-xs text-slate-600">
          <span>
            Showing page <strong>{page}</strong> of{" "}
            <strong>{totalPages}</strong> ({totalLeads} total leads)
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1 || loading}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Lead Call & Order Drawer */}
      {(selectedLead || drawerLoading) && (
        <div
          onClick={() => setSelectedLead(null)}
          className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[1px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex h-full w-full max-w-lg flex-col overflow-y-auto bg-white shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {selectedLead?.name ?? "Loading..."}
                </h2>
                {selectedLead && (
                  <p className="text-xs text-slate-500">
                    {selectedLead.campaignName || "Meta Lead"} •{" "}
                    {selectedLead.city || "No city"}
                  </p>
                )}
              </div>
              <button
                onClick={() => setSelectedLead(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {selectedLead && (
              <div className="space-y-6 p-6">
                {drawerError && (
                  <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                    {drawerError}
                  </div>
                )}

                {/* Quick Call & Contact Card */}
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-slate-500 uppercase">
                        Phone Number
                      </div>
                      <div className="mt-0.5 text-base font-bold text-slate-900">
                        {selectedLead.phone}
                      </div>
                      {selectedLead.email && (
                        <div className="mt-1 flex items-center gap-1 text-xs text-slate-600">
                          <Mail className="h-3.5 w-3.5" />
                          {selectedLead.email}
                        </div>
                      )}
                    </div>
                    <a
                      href="https://platform.teleforce.in/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-emerald-700"
                    >
                      <Phone className="h-3.5 w-3.5" /> Call Lead
                    </a>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3">
                    <LeadStatusBadge status={selectedLead.status} />
                    {selectedLead.order && (
                      <OrderStatusBadge status={selectedLead.order.status} />
                    )}
                  </div>
                </div>

                {selectedLead.disease && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4">
                    <div className="text-xs font-semibold tracking-wide text-amber-800 uppercase">
                      Disease / Problem
                    </div>
                    <div className="mt-1 text-sm text-slate-800">
                      {selectedLead.disease}
                    </div>
                  </div>
                )}

                {selectedLead.repeatHistory &&
                  selectedLead.repeatHistory.length > 0 && (
                    <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                      <div className="text-xs font-semibold tracking-wide text-amber-900 uppercase">
                        Repeat Customer History ({selectedLead.repeatHistory.length})
                      </div>
                      <div className="mt-2 space-y-1.5 text-xs">
                        {selectedLead.repeatHistory.map((rep) => (
                          <div
                            key={rep.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/80 px-2.5 py-1.5"
                          >
                            <div>
                              <span className="font-semibold text-slate-800">
                                {rep.name}
                              </span>{" "}
                              <span className="text-slate-500">
                                ({new Date(rep.receivedAt).toLocaleDateString("en-GB")})
                              </span>
                              {rep.order && (
                                <div className="text-[11px] text-emerald-700">
                                  Order: {rep.order.productName} (₹
                                  {rep.order.totalAmount.toLocaleString("en-IN")} •{" "}
                                  {rep.order.status})
                                </div>
                              )}
                            </div>
                            <LeadStatusBadge status={rep.status} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                {/* Manager Reassignment */}
                {(user.role === "ADMIN" || user.role === "TEAM_LEAD") && (
                  <div>
                    <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                      <UserPlus className="h-3.5 w-3.5" /> Assigned Calling Agent
                    </label>
                    <select
                      value={selectedLead.assignedAgentId ?? ""}
                      onChange={(e) => handleReassign(e.target.value)}
                      className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                    >
                      <option value="">Unassigned</option>
                      {agents.map((ag) => (
                        <option key={ag.id} value={ag.id}>
                          {ag.name} {ag.isActive ? "" : "(Paused)"}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Existing Order Summary if already submitted */}
                {selectedLead.order && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2 font-bold text-emerald-900">
                      <span>Order Submitted to Manager</span>
                      <div className="flex items-center gap-2">
                        <OrderStatusBadge status={selectedLead.order.status} />
                        {user.role === "AGENT" &&
                          selectedLead.order.status !== "DISPATCHED" &&
                          selectedLead.order.status !== "CANCELLED" && (
                          <button
                            type="button"
                            onClick={() => setEditingOrder((v) => !v)}
                            className="inline-flex items-center gap-1 rounded-md border border-emerald-300 bg-white px-2 py-1 text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100"
                          >
                            <Pencil className="h-3 w-3" />
                            {editingOrder ? "Cancel Edit" : "Edit Order"}
                          </button>
                        )}
                        {user.role === "AGENT" && (
                          <button
                            type="button"
                            onClick={() => {
                              setEditingOrder(false);
                              setAddingOrderForLead((v) => !v);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-indigo-300 bg-white px-2 py-1 text-[11px] font-semibold text-indigo-800 hover:bg-indigo-50"
                          >
                            <Plus className="h-3 w-3" />
                            {addingOrderForLead ? "Cancel New Order" : "Place Another Order"}
                          </button>
                        )}
                        {selectedLead.order.status === "CANCELLED" && (
                          <button
                            type="button"
                            onClick={() => setEditingOrder((v) => !v)}
                            className="inline-flex items-center gap-1 rounded-md bg-indigo-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700"
                          >
                            <RotateCcw className="h-3 w-3" />
                            {editingOrder ? "Cancel Reorder" : "Reorder"}
                          </button>
                        )}
                      </div>
                    </div>

                    {addingOrderForLead ? (
                      <div className="mt-3 border-t border-emerald-200 pt-3">
                        <PlaceOrderForm
                          key={selectedLead.order.id + "-additional"}
                          onSubmit={handleSubmitOrder}
                          submitting={savingCall}
                          submitLabel="Place Another Order"
                          initialValue={{
                            items:
                              selectedLead.order.items &&
                              selectedLead.order.items.length > 0
                                ? selectedLead.order.items.map((i) => ({
                                    productId: i.productId ?? undefined,
                                    productName: i.productName,
                                    quantity: i.quantity,
                                    unitPrice: i.unitPrice,
                                  }))
                                : [
                                    {
                                      productName: selectedLead.order.productName,
                                      quantity: selectedLead.order.quantity,
                                      unitPrice: Number(
                                        (
                                          selectedLead.order.totalAmount /
                                          Math.max(1, selectedLead.order.quantity)
                                        ).toFixed(2)
                                      ),
                                    },
                                  ],
                            totalAmount: selectedLead.order.totalAmount,
                            shippingAddress: selectedLead.order.shippingAddress,
                            shippingArea: selectedLead.order.shippingArea ?? undefined,
                            shippingCity: selectedLead.order.shippingCity ?? undefined,
                            shippingState: selectedLead.order.shippingState ?? undefined,
                            shippingPincode: selectedLead.order.shippingPincode ?? undefined,
                            paymentMethod:
                              selectedLead.order.paymentMethod === "PREPAID"
                                ? "PREPAID"
                                : "COD",
                            tokenAmount:
                              Number(selectedLead.order.tokenAmount) || 0,
                          }}
                        />
                      </div>
                    ) : editingOrder ? (
                      <div className="mt-3 border-t border-emerald-200 pt-3">
                        <PlaceOrderForm
                          key={selectedLead.order.id + "-edit"}
                          onSubmit={handleSubmitOrder}
                          submitting={savingCall}
                          submitLabel={
                            selectedLead.order.status === "CANCELLED"
                              ? "Place Reorder & Send to Manager"
                              : "Save Updated Order Details"
                          }
                          initialValue={{
                            items:
                              selectedLead.order.items &&
                              selectedLead.order.items.length > 0
                                ? selectedLead.order.items.map((i) => ({
                                    productId: i.productId ?? undefined,
                                    productName: i.productName,
                                    quantity: i.quantity,
                                    unitPrice: i.unitPrice,
                                  }))
                                : [
                                    {
                                      productName: selectedLead.order.productName,
                                      quantity: selectedLead.order.quantity,
                                      unitPrice: Number(
                                        (
                                          selectedLead.order.totalAmount /
                                          Math.max(1, selectedLead.order.quantity)
                                        ).toFixed(2)
                                      ),
                                    },
                                  ],
                            totalAmount: selectedLead.order.totalAmount,
                            shippingAddress: selectedLead.order.shippingAddress,
                            shippingArea: selectedLead.order.shippingArea ?? undefined,
                            shippingCity:
                              selectedLead.order.shippingCity ?? undefined,
                            shippingState:
                              selectedLead.order.shippingState ?? undefined,
                            shippingPincode:
                              selectedLead.order.shippingPincode ?? undefined,
                            paymentMethod:
                              selectedLead.order.paymentMethod === "PREPAID"
                                ? "PREPAID"
                                : "COD",
                            tokenAmount:
                              Number(selectedLead.order.tokenAmount) || 0,
                          }}
                        />
                      </div>
                    ) : (
                      <div className="mt-2 space-y-1 text-emerald-900">
                        {selectedLead.order.items &&
                        selectedLead.order.items.length > 0 ? (
                          <ul className="space-y-1">
                            {selectedLead.order.items.map((item) => (
                              <li
                                key={item.id}
                                className="flex justify-between gap-2"
                              >
                                <span className="font-semibold">
                                  {item.productName} × {item.quantity}
                                </span>
                                <span>
                                  ₹{item.lineTotal.toLocaleString("en-IN")}
                                </span>
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <div>
                            Product:{" "}
                            <span className="font-semibold">
                              {selectedLead.order.productName} ×{" "}
                              {selectedLead.order.quantity}
                            </span>
                          </div>
                        )}
                        <div>
                          Total Amount:{" "}
                          <span className="font-semibold">
                            ₹
                            {selectedLead.order.totalAmount.toLocaleString(
                              "en-IN"
                            )}
                          </span>
                        </div>
                        <div>
                          Address: {selectedLead.order.shippingAddress}
                          {[
                            selectedLead.order.shippingCity,
                            selectedLead.order.shippingState,
                            selectedLead.order.shippingPincode,
                          ]
                            .filter(Boolean)
                            .join(", ")
                            ? ` (${[
                                selectedLead.order.shippingCity,
                                selectedLead.order.shippingState,
                                selectedLead.order.shippingPincode,
                              ]
                                .filter(Boolean)
                                .join(", ")})`
                            : ""}
                        </div>
                        {selectedLead.order.shippingArea && (
                          <div>Area: {selectedLead.order.shippingArea}</div>
                        )}
                        {user.role !== "AGENT" &&
                          user.role !== "CONFIRMATION_EXECUTIVE" &&
                          selectedLead.order.trackingNumber && (
                          <div>
                            Dispatch: {selectedLead.order.courierName} (
                            {selectedLead.order.trackingNumber})
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Call Status Update Form */}
                <form
                  onSubmit={handleUpdateCallStatus}
                  className="space-y-3 rounded-xl border border-slate-200 p-4"
                >
                  <div className="text-xs font-bold tracking-wide text-slate-700 uppercase">
                    Update Call Status
                  </div>
                  {(user.role === "AGENT" || user.role === "ADMIN") && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-600">
                        Source
                      </label>
                      <select
                        value={leadSource}
                        onChange={(e) => setLeadSource(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                      >
                        <option value="">
                          {selectedLead.source
                            ? `Keep (${selectedLead.source})`
                            : "Select Source"}
                        </option>
                        {LEAD_SOURCES.map((src) => (
                          <option key={src} value={src}>
                            {src}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <select
                    value={callStatus}
                    onChange={(e) => setCallStatus(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  >
                    <option value="CONTACTED">Contacted</option>
                    <option value="NO_ANSWER">No Answer</option>
                    <option value="CALLBACK_SCHEDULED">Callback Scheduled</option>
                    <option value="NOT_INTERESTED">Not Interested</option>
                    <option value="WRONG_NUMBER">Wrong Number</option>
                  </select>
                  {callStatus === "CALLBACK_SCHEDULED" && (
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-purple-800">
                        Callback Date &amp; Time (optional)
                      </label>
                      <CallbackDateTimePicker
                        value={callbackAtInput}
                        onChange={setCallbackAtInput}
                      />
                    </div>
                  )}
                  <p className="text-xs text-slate-500">
                    Wrong Number leads are removed from distributed lead and
                    conversion rate counts. Any available lead is reassigned
                    automatically.
                  </p>
                  <textarea
                    rows={2}
                    value={callNotes}
                    onChange={(e) => setCallNotes(e.target.value)}
                    placeholder="Call notes (e.g. asked to call back at 5 PM)..."
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  />
                  {(user.role === "ADMIN" || user.role === "AGENT") && (
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="submit"
                        disabled={savingCall}
                        className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                      >
                        Save Call Update
                      </button>
                      {!selectedLead.order && (
                        <button
                          type="button"
                          onClick={() => setShowOrderForm((v) => !v)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                        >
                          <Send className="h-3.5 w-3.5" />
                          {showOrderForm ? "Hide Place Order Form" : "Place Order"}
                        </button>
                      )}
                    </div>
                  )}
                </form>

                {/* Submit Order Form */}
                {(user.role === "ADMIN" || user.role === "AGENT") &&
                  showOrderForm &&
                  !selectedLead.order && (
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4">
                    <PlaceOrderForm
                      onSubmit={handleSubmitOrder}
                      submitting={savingCall}
                    />
                  </div>
                )}

                {/* Call History */}
                <div>
                  <div className="mb-2 text-xs font-bold tracking-wide text-slate-500 uppercase">
                    Call Activity Log
                  </div>
                  <div className="space-y-2">
                    {selectedLead.callLogs.map((log) => (
                      <div
                        key={log.id}
                        className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-slate-800">
                            {log.agent.name} •{" "}
                            {LEAD_STATUS_LABELS[log.outcome as keyof typeof LEAD_STATUS_LABELS] ??
                              log.outcome}
                          </span>
                          <span className="text-[11px] text-slate-400">
                            {new Date(log.calledAt).toLocaleString()}
                          </span>
                        </div>
                        {log.notes && (
                          <p className="mt-1 text-slate-600">{log.notes}</p>
                        )}
                      </div>
                    ))}
                    {selectedLead.callLogs.length === 0 && (
                      <div className="text-xs text-slate-400">
                        No calls logged yet.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Manual Add Lead Modal */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleCreateManualLead}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Add Lead Manually
              </h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <input
              type="text"
              required
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Full Name *"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
            <input
              type="tel"
              inputMode="numeric"
              pattern="[0-9]{10}"
              maxLength={10}
              required
              value={newPhone}
              onChange={(e) =>
                setNewPhone(e.target.value.replace(/\D/g, "").slice(0, 10))
              }
              placeholder="10-digit Mobile Number *"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
            <input
              type="email"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="Email (optional)"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={newCity}
                onChange={(e) => setNewCity(e.target.value)}
                placeholder="City"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
              <input
                type="text"
                value={newCampaign}
                onChange={(e) => setNewCampaign(e.target.value)}
                placeholder="Campaign Name"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </div>
            <input
              type="text"
              value={newDisease}
              onChange={(e) => setNewDisease(e.target.value)}
              placeholder="Disease / Problem (optional)"
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
            />
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                Source
              </label>
              <select
                value={newSource}
                onChange={(e) => setNewSource(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              >
                {LEAD_SOURCES.map((src) => (
                  <option key={src} value={src}>
                    {src}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                Create &amp; Auto-Assign
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Manual Punch Order Modal */}
      {showManualOrderModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Punch Manual Order
                </h3>
                <p className="text-xs text-slate-500">
                  Type the customer lead details and submit an order directly to
                  the manager.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowManualOrderModal(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {manualOrderError && (
              <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {manualOrderError}
              </div>
            )}

            <div className="mb-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <div className="text-xs font-bold tracking-wide text-slate-700 uppercase">
                Customer Lead Details
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  value={manualLeadName}
                  onChange={(e) => setManualLeadName(e.target.value)}
                  placeholder="Customer Name *"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
                <input
                  type="tel"
                  inputMode="numeric"
                  pattern="[0-9]{10}"
                  maxLength={10}
                  required
                  value={manualLeadPhone}
                  onChange={(e) =>
                    setManualLeadPhone(e.target.value.replace(/\D/g, "").slice(0, 10))
                  }
                  placeholder="10-digit Mobile Number *"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="email"
                  value={manualLeadEmail}
                  onChange={(e) => setManualLeadEmail(e.target.value)}
                  placeholder="Email (optional)"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
                <input
                  type="text"
                  value={manualLeadDisease}
                  onChange={(e) => setManualLeadDisease(e.target.value)}
                  placeholder="Disease / Problem (optional)"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                />
              </div>
              {(user.role === "AGENT" || user.role === "ADMIN") && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-600">
                    Source
                  </label>
                  <select
                    value={manualLeadSource}
                    onChange={(e) => setManualLeadSource(e.target.value)}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                  >
                    {LEAD_SOURCES.map((src) => (
                      <option key={src} value={src}>
                        {src}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <PlaceOrderForm
              onSubmit={handlePunchManualOrder}
              submitting={submittingManualOrder}
              submitLabel="Punch Order & Send to Manager"
            />
          </div>
        </div>
      )}
    </div>
  );
}

export default function LeadsPage() {
  return <AppShell>{(user) => <LeadsContent user={user} />}</AppShell>;
}
