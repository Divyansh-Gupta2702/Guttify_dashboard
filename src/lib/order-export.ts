import * as XLSX from "xlsx";

export type OrderExportSheetType =
  | "confirmation"
  | "dispatch"
  | "logistics"
  | "master";

export const CONFIRMATION_EXCEL_COLUMNS = [
  "DATE",
  "NAME",
  "CUSTOMER NUMBER",
  "Order",
  "ADDRESS",
  "DISTRICT",
  "STATE",
  "PIN CODE",
  "PAYMENT MODE",
  "PREPAID AMOUNT",
  "COD AMOUNT",
] as const;

export const DISPATCH_EXCEL_COLUMNS = [
  "DATE",
  "NAME",
  "CUSTOMER NUMBER",
  "Order",
  "ALTERNATE NUMBER",
  "DELIVERY TEAM NUMBER",
  "ADDRESS",
  "DISTRICT",
  "STATE",
  "PIN CODE",
  "PAYMENT MODE",
  "PREPAID AMOUNT",
  "COD AMOUNT",
  "BOX WEIGHT",
  "DOCKET ID",
  "COURIER",
] as const;

export const LOGISTICS_EXCEL_COLUMNS = [
  "DATE",
  "NAME",
  "CUSTOMER NUMBER",
  "Order",
  "ADDRESS",
  "DISTRICT",
  "STATE",
  "PIN CODE",
  "PAYMENT MODE",
  "PREPAID AMOUNT",
  "COD AMOUNT",
  "ORDER STATUS",
] as const;

export const MASTER_EXCEL_COLUMNS = [
  "DATE",
  "NAME",
  "CUSTOMER NUMBER",
  "Order",
  "ALTERNATE NUMBER",
  "DELIVERY TEAM NUMBER",
  "ADDRESS",
  "DISTRICT",
  "STATE",
  "PIN CODE",
  "PAYMENT MODE",
  "PREPAID AMOUNT",
  "COD AMOUNT",
  "BOX WEIGHT",
  "DOCKET ID",
  "COURIER",
  "ORDER STATUS",
] as const;

export const ORDER_EXCEL_COLUMNS = DISPATCH_EXCEL_COLUMNS;

export type OrderExcelColumn = (typeof MASTER_EXCEL_COLUMNS)[number];

const SHEET_COLUMNS: Record<OrderExportSheetType, readonly OrderExcelColumn[]> =
  {
    confirmation: CONFIRMATION_EXCEL_COLUMNS,
    dispatch: DISPATCH_EXCEL_COLUMNS,
    logistics: LOGISTICS_EXCEL_COLUMNS,
    master: MASTER_EXCEL_COLUMNS,
  };

const COLUMN_WIDTHS: Record<OrderExcelColumn, number> = {
  DATE: 14,
  NAME: 22,
  "CUSTOMER NUMBER": 16,
  "ALTERNATE NUMBER": 18,
  "DELIVERY TEAM NUMBER": 20,
  ADDRESS: 36,
  DISTRICT: 18,
  STATE: 18,
  "PIN CODE": 12,
  "PAYMENT MODE": 14,
  "PREPAID AMOUNT": 15,
  "COD AMOUNT": 14,
  "BOX WEIGHT": 13,
  "DOCKET ID": 18,
  COURIER: 14,
  "ORDER STATUS": 18,
  Order: 34,
};

export interface OrderExportRecord {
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
  status: string;
  shipmentStatus?: string | null;
  courierName?: string | null;
  trackingNumber?: string | null;
  confirmedAt?: string | Date | null;
  dispatchedAt?: string | Date | null;
  createdAt: string | Date;
  lead?: {
    name?: string | null;
    phone?: string | null;
    city?: string | null;
  } | null;
  items?: Array<{
    productName: string;
    quantity: number;
  }>;
}

export function formatOrderDateForExport(
  dateInput: string | Date | null | undefined
): string {
  if (!dateInput) return "";
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  if (Number.isNaN(d.getTime())) return "";
  const day = d.toLocaleDateString("en-GB", { day: "2-digit" });
  const month = d.toLocaleDateString("en-GB", { month: "short" });
  const year = d.toLocaleDateString("en-GB", { year: "numeric" });
  return `${day} ${month}, ${year}`;
}

function formatOrderItemsSummary(order: OrderExportRecord): string {
  if (order.items && order.items.length > 0) {
    return order.items
      .map((item) =>
        item.quantity > 1
          ? `${item.productName} (×${item.quantity})`
          : item.productName
      )
      .join(", ");
  }
  return order.quantity > 1
    ? `${order.productName} (×${order.quantity})`
    : order.productName;
}

function formatOrderStatusLabel(order: OrderExportRecord): string {
  if (order.shipmentStatus === "IN_TRANSIT") return "In Transit";
  if (order.shipmentStatus === "DELIVERED") return "Delivered";
  if (order.shipmentStatus === "RTO") return "RTO";
  if (order.status === "PENDING_CONFIRMATION") return "Pending Confirmation";
  if (order.status === "CONFIRMED") return "Confirmed";
  if (order.status === "DISPATCHED") return "Dispatched";
  if (order.status === "CANCELLED") return "Cancelled";
  return order.status;
}

export function getColumnsForSheet(
  sheetType: OrderExportSheetType
): readonly OrderExcelColumn[] {
  return SHEET_COLUMNS[sheetType];
}

export function buildOrderExcelRows(
  orders: OrderExportRecord[],
  sheetType: OrderExportSheetType = "dispatch"
): Array<Partial<Record<OrderExcelColumn, string | number>>> {
  const columns = getColumnsForSheet(sheetType);

  return orders.map((order) => {
    const isPrepaid = order.paymentMethod === "PREPAID";
    const total = Math.max(0, Math.round(Number(order.totalAmount) || 0));
    const token = Math.max(0, Math.round(Number(order.tokenAmount) || 0));
    const prepaidAmount = isPrepaid ? total : Math.min(total, token);
    const codAmount = isPrepaid ? 0 : Math.max(0, total - prepaidAmount);

    const addressParts = [order.shippingAddress, order.shippingArea]
      .map((part) => (part ?? "").trim())
      .filter(Boolean);

    const fullRow: Record<OrderExcelColumn, string | number> = {
      DATE: formatOrderDateForExport(
        order.confirmedAt || order.dispatchedAt || order.createdAt
      ),
      NAME: (order.lead?.name ?? "").trim(),
      "CUSTOMER NUMBER": (order.lead?.phone ?? "").trim(),
      "ALTERNATE NUMBER": "",
      "DELIVERY TEAM NUMBER": "",
      ADDRESS: addressParts.join(", "),
      DISTRICT: (order.shippingCity || order.lead?.city || "").trim(),
      STATE: (order.shippingState ?? "").trim(),
      "PIN CODE": (order.shippingPincode ?? "").trim(),
      "PAYMENT MODE": isPrepaid ? "PREPAID" : "COD",
      "PREPAID AMOUNT": prepaidAmount,
      "COD AMOUNT": codAmount,
      "BOX WEIGHT": "",
      "DOCKET ID": (order.trackingNumber ?? "").trim(),
      COURIER: (order.courierName ?? "").trim(),
      "ORDER STATUS": formatOrderStatusLabel(order),
      Order: formatOrderItemsSummary(order),
    };

    const filteredRow: Partial<Record<OrderExcelColumn, string | number>> = {};
    for (const col of columns) {
      filteredRow[col] = fullRow[col];
    }
    return filteredRow;
  });
}

export function createOrdersExcelBuffer(
  orders: OrderExportRecord[],
  options?: { sheetType?: OrderExportSheetType; sheetName?: string }
): Buffer {
  const sheetType = options?.sheetType ?? "dispatch";
  const sheetName = options?.sheetName ?? "Orders";
  const columns = getColumnsForSheet(sheetType);
  const rows = buildOrderExcelRows(orders, sheetType);
  const worksheet = XLSX.utils.json_to_sheet(rows, {
    header: [...columns],
  });
  worksheet["!cols"] = columns.map((col) => ({ wch: COLUMN_WIDTHS[col] }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sheetName);
  return XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }) as Buffer;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildOrderSlipCardHtml(order: OrderExportRecord): string {
  const orderDate = formatOrderDateForExport(
    order.confirmedAt || order.createdAt
  );
  const district = order.shippingCity || order.lead?.city || "";
  const state = order.shippingState || "";
  const pincode = order.shippingPincode || "";
  const area = order.shippingArea || "";
  const address = order.shippingAddress || "";
  const token = Math.max(0, Number(order.tokenAmount) || 0);
  const codDue = Math.max(0, Math.round(order.totalAmount - token));
  const amount = Number.isInteger(order.totalAmount)
    ? String(order.totalAmount)
    : String(Math.round(order.totalAmount));
  const paymentMode = order.paymentMethod === "PREPAID" ? "PREPAID" : "COD";
  const paymentLine =
    paymentMode === "COD" && token > 0
      ? `Payment Mode - COD - ${codDue}/- (Token Paid: ₹${Math.round(token)}/-)`
      : `Payment Mode - ${paymentMode} - ${amount}/-`;
  const medicineNames =
    order.items && order.items.length > 0
      ? order.items
          .map((item) =>
            item.quantity > 1
              ? `${item.productName} (×${item.quantity})`
              : item.productName
          )
          .join(", ")
      : order.productName;

  return `<div class="slip">
    <div class="section">
      <div class="line"><span class="bold">Order Date :-</span> ${escapeHtml(orderDate)}</div>
      <div class="line"><span class="bold">Products :-</span> ${escapeHtml(medicineNames)}</div>
    </div>

    <div class="section">
      <div class="line"><span class="bold">Name :-</span> ${escapeHtml(order.lead?.name ?? "")}</div>
      <div class="line"><span class="bold">Contact :-</span> ${escapeHtml(order.lead?.phone ?? "")}</div>
      <div class="line"><span class="bold">Address :-</span> ${escapeHtml(address)}</div>
      ${area ? `<div class="line"><span class="bold">Post Office / Area :-</span> ${escapeHtml(area)}</div>` : ""}
      ${district ? `<div class="line"><span class="bold">District :-</span> ${escapeHtml(district)}</div>` : ""}
      ${state ? `<div class="line"><span class="bold">State :-</span> ${escapeHtml(state)}</div>` : ""}
      ${pincode ? `<div class="line"><span class="bold">Pin Code :-</span> ${escapeHtml(pincode)}</div>` : ""}
    </div>

    <div class="section bold">
      ${escapeHtml(paymentLine)}
    </div>

    <div class="section">
      <div class="line bold">FROM,</div>
      <div class="line bold">Pickup and Return Address:</div>
      <div class="line">Ideawise Technologies Pvt. Ltd.,</div>
      <div class="line">Gurgaon sector 49 ,</div>
      <div class="line">Pin Code 122018</div>
      <div class="line">Mobile No.: 8929520660</div>
    </div>
  </div>`;
}

export function getDayBoundsUtc(
  dateStr: string,
  tz = "Asia/Kolkata"
): { startIso: string; endIso: string } {
  const [y, m, d] = dateStr.split("-").map((n) => parseInt(n, 10));
  const approxUtc = Date.UTC(y, m - 1, d, 0, 0, 0);

  let safeTz = tz;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: safeTz });
  } catch {
    safeTz = "Asia/Kolkata";
  }

  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: safeTz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).formatToParts(new Date(approxUtc));

  const get = (type: string) =>
    parseInt(parts.find((p) => p.type === type)?.value ?? "0", 10);
  const localHour = get("hour") === 24 ? 0 : get("hour");
  const tzAsUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    localHour,
    get("minute"),
    get("second")
  );
  const offsetMs = tzAsUtc - approxUtc;
  const startMs = approxUtc - offsetMs;
  const endMs = startMs + 24 * 60 * 60 * 1000;

  return {
    startIso: new Date(startMs).toISOString(),
    endIso: new Date(endMs).toISOString(),
  };
}

export function chunkArray<T>(items: T[], size: number): T[][] {
  if (size <= 0) return [items];
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

export function buildOrderSlipsPrintHtml(
  orders: OrderExportRecord[],
  options?: { perPage?: number; title?: string }
): string {
  const perPage = options?.perPage ?? 1;
  const title = options?.title ?? "Order Slips";

  if (perPage <= 1) {
    const first = orders[0];
    const slipHtml = first ? buildOrderSlipCardHtml(first) : "";
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title></title>
  <style>
    @page { margin: 0; }
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 14px;
      line-height: 1.55;
      color: #111827;
      margin: 0;
      padding: 14mm;
    }
    .slip {
      max-width: 560px;
      border: 1px solid #d1d5db;
      padding: 20px 24px;
    }
    .section { margin-bottom: 16px; }
    .section:last-child { margin-bottom: 0; }
    .line { margin: 2px 0; white-space: pre-wrap; }
    .bold { font-weight: 700; }
  </style>
</head>
<body>
  ${slipHtml}
</body>
</html>`;
  }

  const pages = chunkArray(orders, perPage)
    .map((pair) => {
      const slipsHtml = pair.map((order) => buildOrderSlipCardHtml(order)).join("\n");
      return `<div class="print-page">${slipsHtml}</div>`;
    })
    .join("\n");

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <title></title>
  <style>
    @page {
      size: A4 portrait;
      margin: 0;
    }
    * {
      box-sizing: border-box;
    }
    body {
      font-family: Arial, Helvetica, sans-serif;
      font-size: 12px;
      line-height: 1.4;
      color: #111827;
      margin: 0;
      padding: 0;
    }
    .print-page {
      display: flex;
      flex-direction: column;
      justify-content: flex-start;
      gap: 8mm;
      height: 297mm;
      padding: 10mm;
      page-break-after: always;
      break-after: page;
    }
    .print-page:last-child {
      page-break-after: auto;
      break-after: auto;
    }
    .slip {
      height: 134mm;
      border: 1px solid #d1d5db;
      padding: 12px 16px;
      overflow: hidden;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .section { margin-bottom: 10px; }
    .section:last-child { margin-bottom: 0; }
    .line { margin: 1.5px 0; white-space: pre-wrap; }
    .bold { font-weight: 700; }
  </style>
</head>
<body>
  ${pages}
</body>
</html>`;
}
