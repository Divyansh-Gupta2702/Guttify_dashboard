"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  MapPin,
  PackageCheck,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { AppShell, ClientUser } from "@/components/AppShell";
import { useRealtimeEvents } from "@/lib/use-realtime-events";
import {
  COURIER_PARTNERS,
  CourierLogo,
  CourierPartner,
  CourierPartnerSelect,
} from "@/components/CourierPartnerSelect";
import { PlaceOrderForm, PlaceOrderPayload } from "@/components/PlaceOrderForm";
import { OrderStatusBadge, ShipmentStatusBadge } from "@/components/StatusBadge";
import { ORDER_STATUS_LABELS, ORDER_STATUSES } from "@/lib/constants";

interface OrderRecord {
  id: string;
  productName: string;
  quantity: number;
  totalAmount: number;
  shippingAddress: string;
  shippingArea?: string | null;
  shippingCity?: string | null;
  shippingState?: string | null;
  shippingPincode?: string | null;
  status: string;
  courierName: string | null;
  trackingNumber?: string | null;
  shipmentStatus: string | null;
  managerNotes: string | null;
  confirmedAt: string | null;
  dispatchedAt: string | null;
  createdAt: string;
  lead: {
    id: string;
    name: string;
    phone: string;
    email: string | null;
    city: string | null;
    campaignName: string | null;
  };
  agent: { id: string; name: string; email: string };
  manager: { id: string; name: string } | null;
  items?: Array<{
    id: string;
    productId?: string | null;
    productName: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }>;
}

interface OpenLeadOption {
  id: string;
  name: string;
  phone: string;
  city: string | null;
  order: { id: string } | null;
}

function OrdersContent({ user }: { user: ClientUser }) {
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalOrders, setTotalOrders] = useState(0);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  // Place Order modal state
  const [showPlaceOrder, setShowPlaceOrder] = useState(false);
  const [openLeads, setOpenLeads] = useState<OpenLeadOption[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [placeOrderError, setPlaceOrderError] = useState<string | null>(null);

  // Edit Order modal state
  const [editingOrder, setEditingOrder] = useState<OrderRecord | null>(null);
  const [addingOrderForLead, setAddingOrderForLead] = useState(false);
  const [editingAddressOnly, setEditingAddressOnly] = useState(false);
  const [editOrderError, setEditOrderError] = useState<string | null>(null);

  // Dispatch modal state
  const [dispatchOrder, setDispatchOrder] = useState<OrderRecord | null>(null);
  const [editingDispatch, setEditingDispatch] = useState(false);
  const [courierName, setCourierName] = useState<CourierPartner>(COURIER_PARTNERS[0]);
  const [trackingNumber, setTrackingNumber] = useState("");

  async function handleUpdateShipment(
    orderId: string,
    shipmentStatus: "IN_TRANSIT" | "DELIVERED" | "RTO"
  ) {
    setBusy(true);
    setToast(null);
    const res = await fetch(`/api/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "UPDATE_SHIPMENT", shipmentStatus }),
    });
    const data = await res.json();
    setBusy(false);
    if (!res.ok) {
      setToast(data.error || "Failed to update shipment status");
      return;
    }
    setToast(`Shipment marked as ${shipmentStatus.replace("_", " ")}.`);
    await loadOrders();
  }
  const [managerNotes, setManagerNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [shipmentFilter, setShipmentFilter] = useState<string>("ALL");

  const loadOrders = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", "50");
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (shipmentFilter !== "ALL") params.set("shipmentStatus", shipmentFilter);
      if (user.role === "AGENT" && search.trim()) {
        params.set("search", search.trim());
      }
      const res = await fetch(`/api/orders?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        setOrders(json.orders);
        setTotalPages(json.totalPages ?? 1);
        setTotalOrders(json.total ?? json.orders.length);
      }
      if (!silent) setLoading(false);
    },
    [statusFilter, shipmentFilter, page, search, user.role]
  );

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useRealtimeEvents(["orders", "leads"], () => {
    void loadOrders(true);
  });

  async function handleOrderAction(
    orderId: string,
    action: "CONFIRM" | "CANCEL"
  ) {
    setBusy(true);
    const res = await fetch(`/api/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    if (res.ok) {
      setToast(
        action === "CONFIRM"
          ? "Order confirmed! Ready for dispatch."
          : "Order cancelled."
      );
      await loadOrders();
    } else {
      const json = await res.json().catch(() => ({}));
      setToast(json.error || "Order action failed.");
    }
    setBusy(false);
  }

  async function openPlaceOrderModal() {
    setPlaceOrderError(null);
    setShowPlaceOrder(true);
    const res = await fetch("/api/leads?hasOrder=false&pageSize=100");
    if (res.ok) {
      const json = await res.json();
      const available = json.leads as OpenLeadOption[];
      setOpenLeads(available);
      setSelectedLeadId(available[0]?.id ?? "");
    }
  }

  async function handlePlaceOrderSubmit(payload: PlaceOrderPayload) {
    if (!selectedLeadId) {
      setPlaceOrderError("Please select a lead first.");
      return;
    }
    setPlaceOrderError(null);
    setBusy(true);
    const summaryLabel = payload.items
      .map((i) => `${i.productName} ×${i.quantity}`)
      .join(", ");
    const res = await fetch(`/api/leads/${selectedLeadId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "ORDER_SUBMITTED",
        callNotes: `Order placed: ${summaryLabel}`,
        order: payload,
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setShowPlaceOrder(false);
      setToast("Order placed and queued for Manager confirmation!");
      await loadOrders();
    } else {
      setPlaceOrderError(json.error || "Failed to place order.");
    }
    setBusy(false);
  }

  async function handleEditOrderSubmit(payload: PlaceOrderPayload) {
    if (!editingOrder) return;
    setEditOrderError(null);
    setBusy(true);

    if (editingAddressOnly) {
      const res = await fetch(`/api/orders/${editingOrder.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_ADDRESS",
          shippingAddress: payload.shippingAddress,
          shippingArea: payload.shippingArea,
          shippingCity: payload.shippingCity,
          shippingState: payload.shippingState,
          shippingPincode: payload.shippingPincode,
        }),
      });
      const json = await res.json();
      if (res.ok) {
        setEditingOrder(null);
        setEditingAddressOnly(false);
        setToast("Shipping address updated!");
        await loadOrders();
      } else {
        setEditOrderError(json.error || "Failed to update shipping address.");
      }
      setBusy(false);
      return;
    }

    const isReorder = editingOrder.status === "CANCELLED";
    const isAdditionalOrder = addingOrderForLead;
    const summaryLabel = payload.items
      .map((i) => `${i.productName} ×${i.quantity}`)
      .join(", ");
    const res = await fetch(`/api/leads/${editingOrder.lead.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "ORDER_SUBMITTED",
        callNotes: `${
          isAdditionalOrder
            ? "Additional order placed"
            : isReorder
              ? "Order reordered"
              : "Order details updated"
        }: ${summaryLabel}`,
        order: payload,
        ...(!isAdditionalOrder ? { orderId: editingOrder.id } : {}),
        ...(isAdditionalOrder ? { newOrder: true } : {}),
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setEditingOrder(null);
      setAddingOrderForLead(false);
      setToast(
        isAdditionalOrder
          ? "Additional order placed and queued for confirmation!"
          : isReorder
            ? "Order reordered and queued for Manager confirmation!"
            : "Order details updated!"
      );
      await loadOrders();
    } else {
      setEditOrderError(json.error || "Failed to update order.");
    }
    setBusy(false);
  }

  async function handleDispatchSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!dispatchOrder) return;
    setBusy(true);
    const isEditing = editingDispatch;
    const res = await fetch(`/api/orders/${dispatchOrder.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: isEditing ? "UPDATE_DISPATCH" : "DISPATCH",
        courierName,
        trackingNumber,
        managerNotes,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      setDispatchOrder(null);
      setEditingDispatch(false);
      setTrackingNumber("");
      setManagerNotes("");
      setToast(
        isEditing
          ? "Dispatch details updated!"
          : data.assignedUnassignedCount > 0
            ? `Order dispatched! ${data.assignedUnassignedCount} unassigned lead(s) assigned.`
            : "Order dispatched! Dashboard conversion rates updated."
      );
      await loadOrders();
    } else {
      const json = await res.json().catch(() => ({}));
      setToast(
        json.error ||
          (isEditing ? "Failed to update dispatch details." : "Failed to dispatch order.")
      );
    }
    setBusy(false);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {user.role === "AGENT"
              ? "My Submitted Orders"
              : user.role === "CONFIRMATION_EXECUTIVE"
                ? "Order Confirmation"
                : user.role === "LOGISTICS_EXECUTIVE"
                  ? "Logistics"
                : user.role === "DISPATCH_EXECUTIVE"
                  ? "Order Dispatch"
                  : "Order Confirmation & Dispatch"}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {user.role === "AGENT"
              ? "Track manager confirmation and dispatch status of orders you submitted."
              : user.role === "CONFIRMATION_EXECUTIVE"
                ? "Review orders submitted by agents and confirm or cancel them."
                : user.role === "LOGISTICS_EXECUTIVE"
                  ? "Track dispatched shipments and update delivery status."
                  : "Review orders, confirm details, and manage dispatch & logistics."}
          </p>
        </div>

        {(user.role === "ADMIN" || user.role === "AGENT") && (
          <button
            onClick={openPlaceOrderModal}
            className="inline-flex items-center gap-1.5 self-start rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
          >
            <Plus className="h-3.5 w-3.5" /> Place Order
          </button>
        )}
      </div>

      {toast && (
        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800">
          <span>{toast}</span>
          <button onClick={() => setToast(null)} className="underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          onClick={() => {
            setStatusFilter("ALL");
            setPage(1);
          }}
          className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
            statusFilter === "ALL"
              ? "bg-indigo-600 text-white"
              : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
          }`}
        >
          All Orders
        </button>
        {ORDER_STATUSES.map((st) => (
          <button
            key={st}
            onClick={() => {
              setStatusFilter(st);
              setPage(1);
            }}
            className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition ${
              statusFilter === st
                ? "bg-indigo-600 text-white"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {ORDER_STATUS_LABELS[st]}
          </button>
        ))}
      </div>

      {user.role === "AGENT" && (
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name, phone, product, or locality"
            aria-label="Search my orders"
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-indigo-500"
          />
        </div>
      )}

      {/* Shipment Status Filter */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
          Logistics:
        </span>
        {(
          [
            { key: "ALL", label: "All Shipments" },
            { key: "IN_TRANSIT", label: "In Transit" },
            { key: "DELIVERED", label: "Delivered" },
            { key: "RTO", label: "RTO" },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            onClick={() => {
              setShipmentFilter(item.key);
              setPage(1);
            }}
            className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
              shipmentFilter === item.key
                ? "bg-slate-900 text-white"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Orders List */}
      <div className="grid gap-4">
        {orders.map((order) => (
          <div
            key={order.id}
            className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:flex-row lg:items-center"
          >
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-base font-bold text-slate-900">
                  {order.lead.name}
                </span>
                <span className="text-xs text-slate-500">{order.lead.phone}</span>
                <OrderStatusBadge status={order.status} />
              </div>

              {order.items && order.items.length > 0 ? (
                <div className="space-y-1 text-sm text-slate-800">
                  {order.items.map((item) => (
                    <div key={item.id} className="font-medium">
                      {item.productName} × {item.quantity}{" "}
                      <span className="text-xs text-slate-500">
                        (₹{item.lineTotal.toLocaleString("en-IN")})
                      </span>
                    </div>
                  ))}
                  <div className="text-sm font-bold text-indigo-700">
                    Total: ₹{order.totalAmount.toLocaleString("en-IN")}
                  </div>
                </div>
              ) : (
                <div className="text-sm font-medium text-slate-800">
                  {order.productName} × {order.quantity} —{" "}
                  <span className="font-bold text-indigo-700">
                    ₹{order.totalAmount.toLocaleString("en-IN")}
                  </span>
                </div>
              )}

              <div className="text-xs text-slate-600">
                <span className="font-semibold">Shipping:</span>{" "}
                {order.shippingAddress}
                {[order.shippingArea, order.shippingCity, order.shippingState]
                  .filter(Boolean)
                  .join(", ")
                  ? `, ${[order.shippingArea, order.shippingCity, order.shippingState]
                      .filter(Boolean)
                      .join(", ")}`
                  : ""}
                {order.shippingPincode ? ` — PIN: ${order.shippingPincode}` : ""}
              </div>

              <div className="flex flex-wrap gap-4 text-xs text-slate-500">
                <span>
                  Agent: <strong className="text-slate-700">{order.agent.name}</strong>
                </span>
                <span>
                  Submitted:{" "}
                  {new Date(order.createdAt).toLocaleString("en-IN", {
                    day: "2-digit",
                    month: "short",
                    year: "numeric",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
                {order.courierName &&
                  user.role !== "CONFIRMATION_EXECUTIVE" && (
                  <span className="inline-flex flex-wrap items-center gap-2 font-medium text-emerald-700">
                    <span className="inline-flex items-center gap-1.5">
                      <CourierLogo name={order.courierName} className="h-4 w-4 shrink-0" />
                      <span>
                        {order.courierName}
                        {user.role !== "AGENT" &&
                          order.trackingNumber &&
                          ` • Tracking: ${order.trackingNumber}`}
                      </span>
                    </span>
                    <ShipmentStatusBadge status={order.shipmentStatus} />
                  </span>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {user.role === "AGENT" &&
                order.status !== "DISPATCHED" &&
                order.status !== "CANCELLED" && (
                <button
                  disabled={busy}
                  onClick={() => {
                    setAddingOrderForLead(false);
                    setEditingAddressOnly(false);
                    setEditOrderError(null);
                    setEditingOrder(order);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit Order
                </button>
              )}

              {(user.role === "ADMIN" || user.role === "AGENT") &&
                order.status === "CANCELLED" && (
                <button
                  disabled={busy}
                  onClick={() => {
                    setAddingOrderForLead(false);
                    setEditingAddressOnly(false);
                    setEditOrderError(null);
                    setEditingOrder(order);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" /> Reorder
                </button>
              )}

              {user.role === "AGENT" && (
                <button
                  disabled={busy}
                  onClick={() => {
                    setEditOrderError(null);
                    setEditingAddressOnly(false);
                    setAddingOrderForLead(true);
                    setEditingOrder(order);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" /> Place Another Order
                </button>
              )}

              {(user.role === "ADMIN" ||
                user.role === "CONFIRMATION_EXECUTIVE" ||
                user.role === "DISPATCH_EXECUTIVE" ||
                user.role === "LOGISTICS_EXECUTIVE") && (
                <>
                  {(user.role === "ADMIN" ||
                    user.role === "CONFIRMATION_EXECUTIVE") &&
                    order.status !== "DISPATCHED" &&
                    order.status !== "CANCELLED" && (
                      <button
                        disabled={busy}
                        onClick={() => {
                          setAddingOrderForLead(false);
                          setEditingAddressOnly(true);
                          setEditOrderError(null);
                          setEditingOrder(order);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                      >
                        <MapPin className="h-3.5 w-3.5" /> Edit Address
                      </button>
                    )}

                  {(user.role === "ADMIN" ||
                    user.role === "CONFIRMATION_EXECUTIVE") &&
                    order.status === "PENDING_CONFIRMATION" && (
                      <button
                        disabled={busy}
                        onClick={() => handleOrderAction(order.id, "CONFIRM")}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" /> Confirm Order
                      </button>
                    )}

                  {(user.role === "ADMIN" ||
                    user.role === "DISPATCH_EXECUTIVE") &&
                    order.status === "CONFIRMED" && (
                      <button
                        disabled={busy}
                        onClick={() => {
                          setEditingDispatch(false);
                          setDispatchOrder(order);
                          setCourierName(COURIER_PARTNERS[0]);
                          setTrackingNumber("");
                          setManagerNotes("");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                      >
                        <Truck className="h-3.5 w-3.5" /> Dispatch Order
                      </button>
                    )}

                  {(user.role === "ADMIN" ||
                    user.role === "DISPATCH_EXECUTIVE") &&
                    order.status === "DISPATCHED" &&
                    order.shipmentStatus === "IN_TRANSIT" && (
                      <button
                        disabled={busy}
                        onClick={() => {
                          setEditingDispatch(true);
                          setDispatchOrder(order);
                          setCourierName(
                            COURIER_PARTNERS.includes(order.courierName as CourierPartner)
                              ? (order.courierName as CourierPartner)
                              : COURIER_PARTNERS[0]
                          );
                          setTrackingNumber(order.trackingNumber || "");
                          setManagerNotes(order.managerNotes || "");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit Dispatch
                      </button>
                    )}

                  {(user.role === "ADMIN" ||
                    user.role === "CONFIRMATION_EXECUTIVE") &&
                    order.status !== "DISPATCHED" &&
                    order.status !== "CANCELLED" && (
                      <button
                        disabled={busy}
                        onClick={() => handleOrderAction(order.id, "CANCEL")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Cancel
                      </button>
                    )}

                  {(user.role === "ADMIN" ||
                    user.role === "LOGISTICS_EXECUTIVE") &&
                    order.status === "DISPATCHED" && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(["IN_TRANSIT", "DELIVERED", "RTO"] as const).map((st) => {
                        const active = order.shipmentStatus === st;
                        const label =
                          st === "IN_TRANSIT"
                            ? "In Transit"
                            : st === "DELIVERED"
                              ? "Delivered"
                              : "RTO";
                        return (
                          <button
                            key={st}
                            onClick={() => handleUpdateShipment(order.id, st)}
                            disabled={busy || active}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition disabled:opacity-60 ${
                              active
                                ? "border-indigo-600 bg-indigo-50 text-indigo-700"
                                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                            }`}
                          >
                            {label}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ))}

        {!loading && orders.length === 0 && (
          <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
            No orders found in this status.
          </div>
        )}
      </div>

      {/* Pagination */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-5 py-3 text-xs text-slate-600 shadow-xs">
        <span>
          Showing page <strong>{page}</strong> of <strong>{totalPages}</strong>{" "}
          ({totalOrders} total orders)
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

      {/* Place Order Modal */}
      {showPlaceOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Place New Order
              </h3>
              <button
                type="button"
                onClick={() => setShowPlaceOrder(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {placeOrderError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {placeOrderError}
              </div>
            )}

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Select Lead *
              </label>
              <select
                required
                value={selectedLeadId}
                onChange={(e) => setSelectedLeadId(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              >
                {openLeads.length === 0 && (
                  <option value="">No open leads without an order</option>
                )}
                {openLeads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.phone}){l.city ? ` • ${l.city}` : ""}
                  </option>
                ))}
              </select>
            </div>

            {openLeads.length > 0 ? (
              <PlaceOrderForm
                onSubmit={handlePlaceOrderSubmit}
                submitting={busy}
                submitLabel="Place Order"
              />
            ) : (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
                All current leads already have an order or no leads exist yet.
              </div>
            )}
          </div>
        </div>
      )}

      {/* Edit Order Modal */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="max-h-[90vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingAddressOnly
                  ? "Edit Shipping Address"
                  : addingOrderForLead
                  ? "Place Another Order"
                  : editingOrder.status === "CANCELLED"
                  ? "Reorder Cancelled Order"
                  : "Edit Order Details"}{" "}
                — {editingOrder.lead.name}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setEditingOrder(null);
                  setAddingOrderForLead(false);
                  setEditingAddressOnly(false);
                }}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {editOrderError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {editOrderError}
              </div>
            )}

            <PlaceOrderForm
              key={
                editingOrder.id +
                (editingAddressOnly ? "-modal-address" : "-modal-edit")
              }
              addressOnly={editingAddressOnly}
              onSubmit={handleEditOrderSubmit}
              submitting={busy}
              submitLabel={
                editingAddressOnly
                  ? "Save Updated Address"
                  : addingOrderForLead
                  ? "Place Another Order"
                  : editingOrder.status === "CANCELLED"
                  ? "Place Reorder & Send to Manager"
                  : "Save Updated Order Details"
              }
              initialValue={{
                items:
                  editingOrder.items && editingOrder.items.length > 0
                    ? editingOrder.items.map((i) => ({
                        productId: i.productId ?? undefined,
                        productName: i.productName,
                        quantity: i.quantity,
                        unitPrice: i.unitPrice,
                      }))
                    : [
                        {
                          productName: editingOrder.productName,
                          quantity: editingOrder.quantity,
                          unitPrice: Number(
                            (
                              editingOrder.totalAmount /
                              Math.max(1, editingOrder.quantity)
                            ).toFixed(2)
                          ),
                        },
                      ],
                totalAmount: editingOrder.totalAmount,
                shippingAddress: editingOrder.shippingAddress,
                shippingArea: editingOrder.shippingArea ?? undefined,
                shippingCity: editingOrder.shippingCity ?? undefined,
                shippingState: editingOrder.shippingState ?? undefined,
                shippingPincode: editingOrder.shippingPincode ?? undefined,
              }}
            />
          </div>
        </div>
      )}

      {/* Dispatch Modal */}
      {dispatchOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <form
            onSubmit={handleDispatchSubmit}
            className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editingDispatch ? "Edit Dispatch Details" : "Dispatch Order"} —{" "}
                {dispatchOrder.lead.name}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setDispatchOrder(null);
                  setEditingDispatch(false);
                }}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
              {dispatchOrder.productName} × {dispatchOrder.quantity} •{" "}
              {dispatchOrder.shippingAddress}
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Courier Partner *
              </label>
              <CourierPartnerSelect
                value={courierName}
                onChange={setCourierName}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Tracking Number / AWB *
              </label>
              <input
                type="text"
                required
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="AWB / Tracking ID"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Manager Notes (optional)
              </label>
              <input
                type="text"
                value={managerNotes}
                onChange={(e) => setManagerNotes(e.target.value)}
                placeholder="Packing / dispatch remarks"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setDispatchOrder(null);
                  setEditingDispatch(false);
                }}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Truck className="h-3.5 w-3.5" />{" "}
                {editingDispatch ? "Save Dispatch Details" : "Confirm & Dispatch"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

export default function OrdersPage() {
  return <AppShell>{(user) => <OrdersContent user={user} />}</AppShell>;
}
