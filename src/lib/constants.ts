export const USER_ROLES = {
  ADMIN: "ADMIN",
  TEAM_LEAD: "TEAM_LEAD",
  DISPATCH_MANAGER: "DISPATCH_MANAGER",
  AGENT: "AGENT",
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

export const LEAD_STATUSES = [
  "NEW",
  "ASSIGNED",
  "CONTACTED",
  "NO_ANSWER",
  "CALLBACK_SCHEDULED",
  "NOT_INTERESTED",
  "WRONG_NUMBER",
  "ORDER_SUBMITTED",
] as const;

export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const ORDER_STATUSES = [
  "PENDING_CONFIRMATION",
  "CONFIRMED",
  "DISPATCHED",
  "CANCELLED",
] as const;

export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const SHIPMENT_STATUSES = ["IN_TRANSIT", "DELIVERED", "RTO"] as const;

export type ShipmentStatus = (typeof SHIPMENT_STATUSES)[number];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "New (Unassigned)",
  ASSIGNED: "Assigned to Agent",
  CONTACTED: "Contacted",
  NO_ANSWER: "No Answer",
  CALLBACK_SCHEDULED: "Callback Scheduled",
  NOT_INTERESTED: "Not Interested",
  WRONG_NUMBER: "Wrong Number",
  ORDER_SUBMITTED: "Order Submitted",
};

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_CONFIRMATION: "Pending Confirmation",
  CONFIRMED: "Confirmed",
  DISPATCHED: "Dispatched",
  CANCELLED: "Cancelled",
};

export const SESSION_COOKIE_NAME = "meta_leads_session";

export const DEFAULT_GMAIL_SEARCH_QUERY =
  'from:facebookmail.com OR from:privyr.com OR subject:"New lead" OR subject:"Assigned Lead"';
