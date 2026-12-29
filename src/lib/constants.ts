export const USER_ROLES = {
  ADMIN: "ADMIN",
  TEAM_LEAD: "TEAM_LEAD",
  CONFIRMATION_EXECUTIVE: "CONFIRMATION_EXECUTIVE",
  DISPATCH_EXECUTIVE: "DISPATCH_EXECUTIVE",
  LOGISTICS_EXECUTIVE: "LOGISTICS_EXECUTIVE",
  AGENT: "AGENT",
} as const;

export type UserRole = (typeof USER_ROLES)[keyof typeof USER_ROLES];

export const USER_ROLE_LABELS: Record<UserRole, string> = {
  ADMIN: "Admin",
  TEAM_LEAD: "Team Lead",
  CONFIRMATION_EXECUTIVE: "Confirmation Executive",
  DISPATCH_EXECUTIVE: "Dispatch Executive",
  LOGISTICS_EXECUTIVE: "Logistics Executive",
  AGENT: "Calling Agent",
};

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
  "ON_HOLD",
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
  ON_HOLD: "On Hold",
  CONFIRMED: "Confirmed",
  DISPATCHED: "Dispatched",
  CANCELLED: "Cancelled",
};

export const LEAD_SOURCES = [
  "Website",
  "Website Repeat",
  "Website RTO",
  "Repeat",
  "RTO",
  "Add to Cart",
  "Dialer",
  "Live",
  "Reference",
  "Incoming",
] as const;

export type LeadSourceOption = (typeof LEAD_SOURCES)[number];

export const SESSION_COOKIE_NAME = "guttify_dashboard_session";

export const DEFAULT_GMAIL_SEARCH_QUERY =
  'from:facebookmail.com OR from:privyr.com OR subject:"New lead" OR subject:"Assigned Lead"';
