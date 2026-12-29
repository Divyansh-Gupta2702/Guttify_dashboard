import React from "react";
import {
  LEAD_STATUS_LABELS,
  LeadStatus,
  ORDER_STATUS_LABELS,
  OrderStatus,
} from "@/lib/constants";

const LEAD_BADGE_COLORS: Record<string, string> = {
  NEW: "bg-slate-100 text-slate-700 border-slate-200",
  ASSIGNED: "bg-blue-50 text-blue-700 border-blue-200",
  CONTACTED: "bg-indigo-50 text-indigo-700 border-indigo-200",
  NO_ANSWER: "bg-amber-50 text-amber-700 border-amber-200",
  CALLBACK_SCHEDULED: "bg-purple-50 text-purple-700 border-purple-200",
  NOT_INTERESTED: "bg-rose-50 text-rose-700 border-rose-200",
  WRONG_NUMBER: "bg-orange-50 text-orange-700 border-orange-200",
  ORDER_SUBMITTED: "bg-emerald-50 text-emerald-700 border-emerald-200",
};

const ORDER_BADGE_COLORS: Record<string, string> = {
  PENDING_CONFIRMATION: "bg-amber-50 text-amber-700 border-amber-200",
  ON_HOLD: "bg-orange-50 text-orange-700 border-orange-200",
  CONFIRMED: "bg-blue-50 text-blue-700 border-blue-200",
  DISPATCHED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  CANCELLED: "bg-rose-50 text-rose-700 border-rose-200",
};

export function LeadStatusBadge({ status }: { status: string }) {
  const color =
    LEAD_BADGE_COLORS[status] ?? "bg-slate-100 text-slate-700 border-slate-200";
  const label = LEAD_STATUS_LABELS[status as LeadStatus] ?? status;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${color}`}
    >
      {label}
    </span>
  );
}

const SHIPMENT_BADGE_COLORS: Record<string, string> = {
  IN_TRANSIT: "bg-sky-50 text-sky-700 border-sky-200",
  DELIVERED: "bg-emerald-50 text-emerald-700 border-emerald-200",
  RTO: "bg-rose-50 text-rose-700 border-rose-200",
};

const SHIPMENT_LABELS: Record<string, string> = {
  IN_TRANSIT: "In Transit",
  DELIVERED: "Delivered",
  RTO: "RTO",
};

export function ShipmentStatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return null;
  const color =
    SHIPMENT_BADGE_COLORS[status] ?? "bg-slate-100 text-slate-700 border-slate-200";
  const label = SHIPMENT_LABELS[status] ?? status;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${color}`}
    >
      {label}
    </span>
  );
}

export function OrderStatusBadge({ status }: { status: string }) {
  const color =
    ORDER_BADGE_COLORS[status] ?? "bg-slate-100 text-slate-700 border-slate-200";
  const label = ORDER_STATUS_LABELS[status as OrderStatus] ?? status;
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium ${color}`}
    >
      {label}
    </span>
  );
}
