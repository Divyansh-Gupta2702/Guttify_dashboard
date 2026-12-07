"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  PackageCheck,
  Pencil,
  Plus,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import { AppShell, ClientUser } from "@/components/AppShell";
import { PlaceOrderForm, PlaceOrderPayload } from "@/components/PlaceOrderForm";
import { OrderStatusBadge } from "@/components/StatusBadge";
import { ORDER_STATUS_LABELS, ORDER_STATUSES } from "@/lib/constants";

interface OrderRecord {
  id: string;
  productName: string;
  quantity: number;
  totalAmount: number;
  shippingAddress: string;
  shippingCity?: string | null;
  shippingState?: string | null;
  shippingPincode?: string | null;
  status: string;
  courierName: string | null;
  trackingNumber: string | null;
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
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);

  // Place Order modal state
  const [showPlaceOrder, setShowPlaceOrder] = useState(false);
  const [openLeads, setOpenLeads] = useState<OpenLeadOption[]>([]);
  const [selectedLeadId, setSelectedLeadId] = useState("");
  const [placeOrderError, setPlaceOrderError] = useState<string | null>(null);

  // Edit Order modal state
  const [editingOrder, setEditingOrder] = useState<OrderRecord | null>(null);
  const [editOrderError, setEditOrderError] = useState<string | null>(null);

  // Dispatch modal state
  const [dispatchOrder, setDispatchOrder] = useState<OrderRecord | null>(null);
  const [courierName, setCourierName] = useState("BlueDart Express");
  const [trackingNumber, setTrackingNumber] = useState("");
  const [managerNotes, setManagerNotes] = useState("");
  const [busy, setBusy] = useState(false);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams();
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    const res = await fetch(`/api/orders?${params.toString()}`);
    if (res.ok) {
      const json = await res.json();
      setOrders(json.orders);
    }
    setLoading(false);
  }, [statusFilter]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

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
    }
    setBusy(false);
  }

  async function openPlaceOrderModal() {
    setPlaceOrderError(null);
    setShowPlaceOrder(true);
    const res = await fetch("/api/leads");
    if (res.ok) {
      const json = await res.json();
      const available = (json.leads as OpenLeadOption[]).filter((l) => !l.order);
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
    const summaryLabel = payload.items
      .map((i) => `${i.productName} ×${i.quantity}`)
      .join(", ");
    const res = await fetch(`/api/leads/${editingOrder.lead.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "ORDER_SUBMITTED",
        callNotes: `Order details updated: ${summaryLabel}`,
        order: payload,
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setEditingOrder(null);
      setToast("Order details updated!");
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
    const res = await fetch(`/api/orders/${dispatchOrder.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "DISPATCH",
        courierName,
        trackingNumber,
        managerNotes,
      }),
    });
    if (res.ok) {
      setDispatchOrder(null);
      setTrackingNumber("");
      setManagerNotes("");
      setToast("Order dispatched! Dashboard conversion rates updated.");
      await loadOrders();
    }
    setBusy(false);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            {user.role === "MANAGER"
              ? "Manager Order Confirmation & Dispatch"
              : "My Submitted Orders"}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500">
            {user.role === "MANAGER"
              ? "Review orders submitted by agents, confirm details, and enter courier tracking to dispatch."
              : "Track manager confirmation and dispatch status of orders you submitted."}
          </p>
        </div>

        <button
          onClick={openPlaceOrderModal}
          className="inline-flex items-center gap-1.5 self-start rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
        >
          <Plus className="h-3.5 w-3.5" /> Place Order
        </button>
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
          onClick={() => setStatusFilter("ALL")}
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
            onClick={() => setStatusFilter(st)}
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
                {[order.shippingCity, order.shippingState]
                  .filter(Boolean)
                  .join(", ")
                  ? `, ${[order.shippingCity, order.shippingState]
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
                  Submitted: {new Date(order.createdAt).toLocaleString()}
                </span>
                {order.courierName && (
                  <span className="font-medium text-emerald-700">
                    {order.courierName} • Tracking: {order.trackingNumber}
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
                    setEditOrderError(null);
                    setEditingOrder(order);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                >
                  <Pencil className="h-3.5 w-3.5" /> Edit Order
                </button>
              )}

              {user.role === "MANAGER" && (
                <>
                  {order.status === "PENDING_CONFIRMATION" && (
                    <button
                      disabled={busy}
                      onClick={() => handleOrderAction(order.id, "CONFIRM")}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      <Check className="h-3.5 w-3.5" /> Confirm Order
                    </button>
                  )}

                  {(order.status === "PENDING_CONFIRMATION" ||
                    order.status === "CONFIRMED") && (
                    <button
                      disabled={busy}
                      onClick={() => {
                        setDispatchOrder(order);
                        setTrackingNumber(
                          `TRK${Math.floor(100000 + Math.random() * 900000)}`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Truck className="h-3.5 w-3.5" /> Dispatch Order
                    </button>
                  )}

                  {order.status !== "DISPATCHED" && order.status !== "CANCELLED" && (
                    <button
                      disabled={busy}
                      onClick={() => handleOrderAction(order.id, "CANCEL")}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" /> Cancel
                    </button>
                  )}

                  {order.status === "DISPATCHED" && (
                    <div className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                      <PackageCheck className="h-4 w-4" /> Dispatched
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
                Edit Order Details — {editingOrder.lead.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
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
              key={editingOrder.id + "-modal-edit"}
              onSubmit={handleEditOrderSubmit}
              submitting={busy}
              submitLabel="Save Updated Order Details"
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
                Dispatch Order — {dispatchOrder.lead.name}
              </h3>
              <button
                type="button"
                onClick={() => setDispatchOrder(null)}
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
              <input
                type="text"
                required
                value={courierName}
                onChange={(e) => setCourierName(e.target.value)}
                placeholder="BlueDart, Delhivery, DTDC..."
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-500"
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
                onClick={() => setDispatchOrder(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                <Truck className="h-3.5 w-3.5" /> Confirm &amp; Dispatch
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
