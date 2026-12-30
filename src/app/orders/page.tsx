"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  FileSpreadsheet,
  History,
  MapPin,
  PackageCheck,
  PauseCircle,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Truck,
  Upload,
  X,
  XCircle,
} from "lucide-react";
import type { DocketMatchResult } from "@/lib/docket-upload";
import {
  buildOrderSlipsPrintHtml,
  type OrderExportSheetType,
} from "@/lib/order-export";
import { AppShell, ClientUser } from "@/components/AppShell";
import { DatePicker } from "@/components/DatePicker";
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
  paymentMethod?: string | null;
  tokenAmount?: number | null;
  orderSource?: string | null;
  status: string;
  courierName: string | null;
  trackingNumber?: string | null;
  shipmentStatus: string | null;
  managerNotes: string | null;
  confirmationRemarks?: string | null;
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
  logs?: Array<{
    id: string;
    actorName: string;
    action: string;
    details?: string | null;
    createdAt: string;
  }>;
}

interface OpenLeadOption {
  id: string;
  name: string;
  phone: string;
  city: string | null;
  order: { id: string } | null;
}

function printHtmlDocument(html: string) {
  const iframe = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.right = "0";
  iframe.style.bottom = "0";
  iframe.style.width = "0";
  iframe.style.height = "0";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow?.document;
  if (!doc || !iframe.contentWindow) {
    document.body.removeChild(iframe);
    return;
  }

  doc.open();
  doc.write(html);
  doc.close();

  iframe.contentWindow.focus();
  iframe.contentWindow.print();
  setTimeout(() => {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }, 1500);
}

function printConfirmedOrderSlip(order: OrderRecord) {
  const html = buildOrderSlipsPrintHtml([order], {
    perPage: 1,
    title: `Order Slip - ${order.lead.name}`,
  });
  printHtmlDocument(html);
}

function getTodayLocalDateInput(): string {
  return new Date().toLocaleDateString("en-CA");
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

  // Upload Docket IDs modal state
  const [showDocketUpload, setShowDocketUpload] = useState(false);
  const [docketResults, setDocketResults] = useState<DocketMatchResult[] | null>(
    null
  );
  const [selectedAmbiguousOrders, setSelectedAmbiguousOrders] = useState<
    Record<number, string>
  >({});
  const [docketUploadError, setDocketUploadError] = useState<string | null>(null);
  const [uploadingDockets, setUploadingDockets] = useState(false);
  const [applyingDockets, setApplyingDockets] = useState(false);
  const [uploadDefaultCourier, setUploadDefaultCourier] =
    useState<CourierPartner>(COURIER_PARTNERS[0]);

  async function handleDocketFileChange(
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDockets(true);
    setDocketUploadError(null);
    setDocketResults(null);
    setSelectedAmbiguousOrders({});

    const formData = new FormData();
    formData.append("file", file);

    try {
      const res = await fetch("/api/orders/upload-dockets", {
        method: "POST",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDocketUploadError(data.error || "Failed to parse Excel file.");
      } else {
        setDocketResults(data.results ?? []);
      }
    } catch {
      setDocketUploadError("Network error while reading Excel file.");
    } finally {
      setUploadingDockets(false);
      e.target.value = "";
    }
  }

  async function handleApplyDockets() {
    if (!docketResults) return;
    const updates: Array<{
      orderId: string;
      docketId: string;
      courierName?: string;
    }> = [];
    for (const row of docketResults) {
      if (row.status === "MATCHED" && row.matchedOrder) {
        updates.push({
          orderId: row.matchedOrder.id,
          docketId: row.docketId,
          courierName: row.courier,
        });
      } else if (row.status === "AMBIGUOUS") {
        const pickedId = selectedAmbiguousOrders[row.rowNumber];
        if (pickedId) {
          updates.push({
            orderId: pickedId,
            docketId: row.docketId,
            courierName: row.courier,
          });
        }
      }
    }

    if (updates.length === 0) {
      setDocketUploadError("No matched orders selected to update.");
      return;
    }

    setApplyingDockets(true);
    setDocketUploadError(null);
    try {
      const res = await fetch("/api/orders/upload-dockets", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          defaultCourier: uploadDefaultCourier,
          updates,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDocketUploadError(data.error || "Failed to save docket IDs.");
      } else {
        setShowDocketUpload(false);
        setDocketResults(null);
        setSelectedAmbiguousOrders({});
        setToast(
          `Saved Docket IDs & marked ${data.updatedCount ?? updates.length} order(s) Dispatched (In Transit).`
        );
        await loadOrders();
      }
    } catch {
      setDocketUploadError("Network error while saving docket IDs.");
    } finally {
      setApplyingDockets(false);
    }
  }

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
  const [stuckOnly, setStuckOnly] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return new URLSearchParams(window.location.search).get("stuck") === "true";
  });
  const [eodDate, setEodDate] = useState<string>(getTodayLocalDateInput);
  const [exportDate, setExportDate] = useState<string>("");
  const [expandedLogOrderId, setExpandedLogOrderId] = useState<string | null>(null);
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [bulkPrinting, setBulkPrinting] = useState(false);
  const [remarksDrafts, setRemarksDrafts] = useState<Record<string, string>>({});
  const [savingRemarksId, setSavingRemarksId] = useState<string | null>(null);
  const [editLeadName, setEditLeadName] = useState("");
  const [editLeadPhone, setEditLeadPhone] = useState("");

  async function handleDownloadExcel() {
    const section: OrderExportSheetType =
      user.role === "CONFIRMATION_EXECUTIVE"
        ? "confirmation"
        : user.role === "DISPATCH_EXECUTIVE"
          ? "dispatch"
          : user.role === "LOGISTICS_EXECUTIVE"
            ? "logistics"
            : "master";

    setDownloadingExcel(true);
    setToast(null);
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const params = new URLSearchParams();
      params.set("section", section);
      params.set("tz", tz);
      if (statusFilter !== "ALL") {
        params.set("status", statusFilter);
      }
      if (shipmentFilter !== "ALL") {
        params.set("shipmentStatus", shipmentFilter);
      }
      if (exportDate) {
        params.set("date", exportDate);
      }

      const res = await fetch(`/api/orders/export?${params.toString()}`);
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        setToast(json.error || "Failed to download Excel file.");
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const match = disposition.match(/filename="([^"]+)"/);
      const filename = match?.[1] || `${section}-orders.xlsx`;

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch {
      setToast("Network error while downloading Excel file.");
    } finally {
      setDownloadingExcel(false);
    }
  }

  async function handleBulkPrintEod() {
    setBulkPrinting(true);
    setToast(null);
    try {
      const tz =
        Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
      const params = new URLSearchParams();
      if (eodDate) params.set("date", eodDate);
      params.set("tz", tz);

      const res = await fetch(`/api/orders/bulk-print?${params.toString()}`);
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setToast(json.error || "Failed to load orders for bulk print.");
        return;
      }
      const slips = (json.orders ?? []) as OrderRecord[];
      if (slips.length === 0) {
        setToast(
          `No confirmed or dispatched orders found for ${json.date || eodDate}.`
        );
        return;
      }
      const html = buildOrderSlipsPrintHtml(slips, {
        perPage: 2,
        title: `Bulk Order Slips - ${json.date || eodDate}`,
      });
      printHtmlDocument(html);
    } catch {
      setToast("Network error while preparing bulk print.");
    } finally {
      setBulkPrinting(false);
    }
  }

  const loadOrders = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true);
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("pageSize", "50");
      if (statusFilter !== "ALL") params.set("status", statusFilter);
      if (shipmentFilter !== "ALL") params.set("shipmentStatus", shipmentFilter);
      if (stuckOnly) params.set("stuck", "true");
      if (search.trim()) {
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
    [statusFilter, shipmentFilter, stuckOnly, page, search]
  );

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

  useRealtimeEvents(["orders", "leads"], () => {
    void loadOrders(true);
  });

  async function handleOrderAction(
    orderId: string,
    action: "CONFIRM" | "CANCEL" | "HOLD"
  ) {
    setBusy(true);
    const draftRemarks = remarksDrafts[orderId];
    const res = await fetch(`/api/orders/${orderId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action,
        ...(draftRemarks !== undefined ? { confirmationRemarks: draftRemarks } : {}),
      }),
    });
    if (res.ok) {
      setToast(
        action === "CONFIRM"
          ? "Order confirmed! Ready for dispatch."
          : action === "HOLD"
            ? "Order put on hold."
            : "Order cancelled."
      );
      await loadOrders();
    } else {
      const json = await res.json().catch(() => ({}));
      setToast(json.error || "Order action failed.");
    }
    setBusy(false);
  }

  async function handleSaveConfirmationRemarks(orderId: string) {
    setSavingRemarksId(orderId);
    try {
      const remarks = remarksDrafts[orderId] ?? "";
      const res = await fetch(`/api/orders/${orderId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_CONFIRMATION_REMARKS",
          confirmationRemarks: remarks,
        }),
      });
      if (res.ok) {
        setToast("Confirmation remarks saved.");
        await loadOrders();
      } else {
        const json = await res.json().catch(() => ({}));
        setToast(json.error || "Failed to save confirmation remarks.");
      }
    } catch {
      setToast("Network error while saving confirmation remarks.");
    } finally {
      setSavingRemarksId(null);
    }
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

    if (
      (user.role === "CONFIRMATION_EXECUTIVE" || user.role === "ADMIN") &&
      !addingOrderForLead &&
      !editingAddressOnly
    ) {
      if (editLeadName.trim().length < 1 || editLeadPhone.trim().length < 3) {
        setEditOrderError("Customer name and phone number are required.");
        setBusy(false);
        return;
      }
      const res = await fetch(`/api/orders/${editingOrder.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "UPDATE_ORDER_DETAILS",
          leadName: editLeadName.trim(),
          leadPhone: editLeadPhone.trim(),
          items: payload.items,
          totalAmount: payload.totalAmount,
          shippingAddress: payload.shippingAddress,
          shippingArea: payload.shippingArea,
          shippingCity: payload.shippingCity,
          shippingState: payload.shippingState,
          shippingPincode: payload.shippingPincode,
          paymentMethod: payload.paymentMethod,
          tokenAmount: payload.tokenAmount,
          orderSource: payload.orderSource,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        setEditingOrder(null);
        setToast("Order & lead details updated!");
        await loadOrders();
      } else {
        setEditOrderError(json.error || "Failed to update order details.");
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

        <div className="flex flex-wrap items-center gap-2 self-start">
          {user.role !== "AGENT" && (
            <>
              <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 shadow-xs">
                <DatePicker
                  value={exportDate}
                  onChange={setExportDate}
                  placeholder="All dates"
                  clearable
                  ariaLabel="Excel export date (optional)"
                />
                <button
                  type="button"
                  disabled={downloadingExcel}
                  onClick={handleDownloadExcel}
                  className="inline-flex items-center gap-1.5 rounded-md bg-emerald-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  {downloadingExcel
                    ? "Exporting..."
                    : user.role === "CONFIRMATION_EXECUTIVE"
                      ? "Confirmation Excel"
                      : user.role === "DISPATCH_EXECUTIVE"
                        ? "Dispatch Excel"
                        : user.role === "LOGISTICS_EXECUTIVE"
                          ? "Logistics Excel"
                          : "Master Excel"}
                </button>
              </div>

              <div className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1 shadow-xs">
                <DatePicker
                  value={eodDate}
                  onChange={setEodDate}
                  placeholder="Select date"
                  ariaLabel="Bulk print date"
                />
                <button
                  type="button"
                  disabled={bulkPrinting}
                  onClick={handleBulkPrintEod}
                  className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  <Printer className="h-3.5 w-3.5" />
                  {bulkPrinting ? "Preparing..." : "Bulk Print (2/page)"}
                </button>
              </div>
            </>
          )}
          {(user.role === "ADMIN" || user.role === "DISPATCH_EXECUTIVE") && (
            <button
              type="button"
              onClick={() => {
                setDocketUploadError(null);
                setDocketResults(null);
                setSelectedAmbiguousOrders({});
                setShowDocketUpload(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-800 shadow-xs hover:bg-emerald-100"
            >
              <Upload className="h-3.5 w-3.5" /> Upload Docket IDs
            </button>
          )}
          {(user.role === "ADMIN" || user.role === "AGENT") && (
            <button
              onClick={openPlaceOrderModal}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-indigo-700"
            >
              <Plus className="h-3.5 w-3.5" /> Place Order
            </button>
          )}
        </div>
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

      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
        <input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
          placeholder={
            user.role === "AGENT" || user.role === "CONFIRMATION_EXECUTIVE"
              ? "Search by name, phone, product, pincode, or locality"
              : "Search by name, phone, product, AWB/docket, or pincode"
          }
          aria-label="Search orders"
          className="w-full rounded-lg border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm outline-none focus:border-indigo-500"
        />
      </div>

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
              setStuckOnly(false);
              setPage(1);
            }}
            className={`rounded-lg px-3 py-1 text-xs font-medium transition ${
              !stuckOnly && shipmentFilter === item.key
                ? "bg-slate-900 text-white"
                : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            {item.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            setStuckOnly((v) => !v);
            setShipmentFilter("ALL");
            setPage(1);
          }}
          className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
            stuckOnly
              ? "bg-amber-600 text-white"
              : "border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
          }`}
        >
          Stuck &gt; 5 Days
        </button>
      </div>

      {/* Orders List */}
      <div className="grid gap-4">
        {orders.map((order) => (
          <div
            key={order.id}
            className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:flex-row lg:items-center"
          >
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="text-base font-bold text-slate-900">
                  {order.lead.name}
                </span>
                <span className="text-xs text-slate-500">{order.lead.phone}</span>
                <OrderStatusBadge status={order.status} />
                {order.orderSource && (
                  <span className="inline-flex items-center rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                    {order.orderSource}
                  </span>
                )}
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
                  Payment:{" "}
                  <strong className="text-slate-700">
                    {order.paymentMethod === "PREPAID" ? "Prepaid" : "COD"}
                  </strong>
                  {(order.tokenAmount ?? 0) > 0 && (
                    <span className="ml-1 text-indigo-700">
                      (Token: ₹{Number(order.tokenAmount).toLocaleString("en-IN")} • COD Due: ₹
                      {Math.max(
                        0,
                        order.totalAmount - Number(order.tokenAmount)
                      ).toLocaleString("en-IN")}
                      )
                    </span>
                  )}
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
                {order.status === "CONFIRMED" &&
                  order.trackingNumber &&
                  (user.role === "ADMIN" ||
                    user.role === "DISPATCH_EXECUTIVE") && (
                    <span className="font-medium text-indigo-700">
                      Docket ID: <strong>{order.trackingNumber}</strong>
                    </span>
                  )}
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

              {order.confirmationRemarks && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-2.5 py-1.5 text-xs text-amber-950">
                  <span className="font-semibold">Confirmation Remarks:</span>{" "}
                  {order.confirmationRemarks}
                </div>
              )}

              {(user.role === "CONFIRMATION_EXECUTIVE" ||
                user.role === "ADMIN") &&
                order.status !== "DISPATCHED" && (
                  <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:items-center">
                    <input
                      type="text"
                      value={
                        remarksDrafts[order.id] ??
                        order.confirmationRemarks ??
                        ""
                      }
                      onChange={(e) =>
                        setRemarksDrafts((prev) => ({
                          ...prev,
                          [order.id]: e.target.value,
                        }))
                      }
                      placeholder="Confirmation remarks (what happened with confirmation)..."
                      className="flex-1 rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-1.5 text-xs text-slate-900 outline-none focus:border-indigo-500 focus:bg-white"
                    />
                    <button
                      type="button"
                      disabled={savingRemarksId === order.id || busy}
                      onClick={() => handleSaveConfirmationRemarks(order.id)}
                      className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      {savingRemarksId === order.id
                        ? "Saving..."
                        : "Save Remarks"}
                    </button>
                  </div>
                )}

              {user.role !== "AGENT" &&
                user.role !== "CONFIRMATION_EXECUTIVE" &&
                order.logs &&
                order.logs.length > 0 && (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedLogOrderId((cur) =>
                        cur === order.id ? null : order.id
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-indigo-600"
                  >
                    <History className="h-3 w-3" />
                    {expandedLogOrderId === order.id
                      ? "Hide History"
                      : `History (${order.logs.length})`}
                  </button>
                  {expandedLogOrderId === order.id && (
                    <div className="mt-2 space-y-1 rounded-lg border border-slate-100 bg-slate-50 p-2.5 text-[11px]">
                      {order.logs.map((log) => (
                        <div
                          key={log.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-slate-600"
                        >
                          <span>
                            <strong className="text-slate-800">
                              {log.actorName}
                            </strong>{" "}
                            • {log.action.replace(/_/g, " ")}
                            {log.details ? ` — ${log.details}` : ""}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {new Date(log.createdAt).toLocaleString("en-IN", {
                              day: "2-digit",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
              {user.role === "AGENT" &&
                (order.status === "PENDING_CONFIRMATION" ||
                  order.status === "ON_HOLD") && (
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
                          setEditingAddressOnly(false);
                          setEditOrderError(null);
                          setEditLeadName(order.lead.name);
                          setEditLeadPhone(order.lead.phone);
                          setEditingOrder(order);
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                      >
                        <Pencil className="h-3.5 w-3.5" /> Edit Order
                      </button>
                    )}

                  {(user.role === "ADMIN" ||
                    user.role === "CONFIRMATION_EXECUTIVE") &&
                    (order.status === "PENDING_CONFIRMATION" ||
                      order.status === "ON_HOLD") && (
                      <button
                        disabled={busy}
                        onClick={() => handleOrderAction(order.id, "CONFIRM")}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" /> Confirm Order
                      </button>
                    )}

                  {(user.role === "ADMIN" ||
                    user.role === "CONFIRMATION_EXECUTIVE") &&
                    order.status !== "DISPATCHED" &&
                    order.status !== "CANCELLED" &&
                    order.status !== "ON_HOLD" && (
                      <button
                        disabled={busy}
                        onClick={() => handleOrderAction(order.id, "HOLD")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-700 hover:bg-orange-100 disabled:opacity-50"
                      >
                        <PauseCircle className="h-3.5 w-3.5" /> Hold Order
                      </button>
                    )}

                  {(user.role === "ADMIN" ||
                    user.role === "CONFIRMATION_EXECUTIVE" ||
                    user.role === "DISPATCH_EXECUTIVE" ||
                    user.role === "LOGISTICS_EXECUTIVE") &&
                    (order.status === "CONFIRMED" ||
                      order.status === "DISPATCHED") && (
                      <button
                        type="button"
                        onClick={() => printConfirmedOrderSlip(order)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Printer className="h-3.5 w-3.5" /> Print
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
                          setTrackingNumber(order.trackingNumber || "");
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

            {(user.role === "CONFIRMATION_EXECUTIVE" || user.role === "ADMIN") &&
              !editingAddressOnly &&
              !addingOrderForLead && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <div className="text-xs font-bold tracking-wide text-slate-700 uppercase">
                    Lead Details
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        Customer Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={editLeadName}
                        onChange={(e) => setEditLeadName(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] font-semibold text-slate-600">
                        Phone Number *
                      </label>
                      <input
                        type="text"
                        required
                        value={editLeadPhone}
                        onChange={(e) => setEditLeadPhone(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500"
                      />
                    </div>
                  </div>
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
                paymentMethod:
                  editingOrder.paymentMethod === "PREPAID" ? "PREPAID" : "COD",
                tokenAmount: Number(editingOrder.tokenAmount) || 0,
                orderSource: editingOrder.orderSource ?? undefined,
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
                Tracking Number / AWB (optional)
              </label>
              <input
                type="text"
                value={trackingNumber}
                onChange={(e) => setTrackingNumber(e.target.value)}
                placeholder="AWB / Tracking ID (optional)"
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
      {/* Upload Docket IDs Modal */}
      {showDocketUpload && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="max-h-[90vh] w-full max-w-3xl space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Upload Docket IDs (Excel / CSV)
                </h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  Upload a spreadsheet with a <strong>Dockit ID</strong> /{" "}
                  <strong>DOCKET I&apos;D</strong> column and customer{" "}
                  <strong>Customer Number</strong> / <strong>Phone No.</strong>{" "}
                  / <strong>Name</strong> columns to attach Docket IDs and
                  mark matched orders as <strong>Dispatched (In Transit)</strong>.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDocketUpload(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {docketUploadError && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700">
                {docketUploadError}
              </div>
            )}

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 px-4 py-6 text-center transition hover:border-indigo-400 hover:bg-indigo-50/30">
              <Upload className="h-6 w-6 text-indigo-600" />
              <span className="mt-2 text-xs font-semibold text-slate-700">
                {uploadingDockets
                  ? "Reading spreadsheet & matching orders..."
                  : "Click to select .xlsx, .xls, or .csv file"}
              </span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                disabled={uploadingDockets || applyingDockets}
                onChange={handleDocketFileChange}
                className="hidden"
              />
            </label>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Default Courier Partner (used if row has no Courier column)
              </label>
              <CourierPartnerSelect
                value={uploadDefaultCourier}
                onChange={setUploadDefaultCourier}
              />
            </div>

            {docketResults && (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-3 text-xs">
                  <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-semibold text-emerald-800">
                    Matched:{" "}
                    {docketResults.filter((r) => r.status === "MATCHED").length}
                  </span>
                  <span className="rounded-full bg-amber-100 px-2.5 py-1 font-semibold text-amber-800">
                    Needs Selection:{" "}
                    {
                      docketResults.filter((r) => r.status === "AMBIGUOUS")
                        .length
                    }
                  </span>
                </div>

                <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase">
                      <tr>
                        <th className="px-3 py-2">Row</th>
                        <th className="px-3 py-2">Customer</th>
                        <th className="px-3 py-2">Dockit ID</th>
                        <th className="px-3 py-2">Match Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(() => {
                        const actionableRows = docketResults.filter(
                          (row) =>
                            row.status === "MATCHED" ||
                            row.status === "AMBIGUOUS"
                        );
                        if (actionableRows.length === 0) {
                          return (
                            <tr>
                              <td
                                colSpan={4}
                                className="px-3 py-6 text-center text-slate-500"
                              >
                                No matched orders or orders needing selection
                                found.
                              </td>
                            </tr>
                          );
                        }
                        return actionableRows.map((row) => (
                          <tr key={row.rowNumber}>
                            <td className="px-3 py-2 text-slate-400">
                              #{row.rowNumber}
                            </td>
                            <td className="px-3 py-2">
                              <div className="font-semibold text-slate-800">
                                {row.name || "—"}
                              </div>
                              <div className="text-[11px] text-slate-500">
                                {row.phone || "—"}
                              </div>
                            </td>
                            <td className="px-3 py-2 font-mono font-semibold text-slate-800">
                              {row.docketId || "—"}
                            </td>
                            <td className="px-3 py-2">
                              {row.status === "MATCHED" && row.matchedOrder && (
                                <span className="text-emerald-700">
                                  Matched: {row.matchedOrder.leadName} (
                                  {row.matchedOrder.status === "DISPATCHED"
                                    ? "Dispatched"
                                    : "Confirmed"}
                                  , ₹{row.matchedOrder.totalAmount})
                                </span>
                              )}
                              {row.status === "AMBIGUOUS" && row.candidates && (
                                <select
                                  value={
                                    selectedAmbiguousOrders[row.rowNumber] ?? ""
                                  }
                                  onChange={(e) =>
                                    setSelectedAmbiguousOrders((prev) => ({
                                      ...prev,
                                      [row.rowNumber]: e.target.value,
                                    }))
                                  }
                                  className="w-full rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-xs text-amber-900 outline-none"
                                >
                                  <option value="">
                                    Select order ({row.candidates.length}{" "}
                                    matches)
                                  </option>
                                  {row.candidates.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.leadName} — {c.productName} (₹
                                      {c.totalAmount})
                                    </option>
                                  ))}
                                </select>
                              )}
                            </td>
                          </tr>
                        ));
                      })()}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowDocketUpload(false)}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={applyingDockets}
                    onClick={handleApplyDockets}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                  >
                    <Check className="h-3.5 w-3.5" />
                    {applyingDockets
                      ? "Dispatching Orders..."
                      : "Save Docket IDs & Dispatch"}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function OrdersPage() {
  return <AppShell>{(user) => <OrdersContent user={user} />}</AppShell>;
}
