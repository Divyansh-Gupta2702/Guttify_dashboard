import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { LIFECHART_DEFAULT_PRODUCTS, resolveProductCode } from "./lifechart-catalog";
import {
  buildOrderExcelRows,
  buildOrderSlipsPrintHtml,
  CONFIRMATION_EXCEL_COLUMNS,
  createOrdersExcelBuffer,
  DISPATCH_EXCEL_COLUMNS,
  getDayBoundsUtc,
  LOGISTICS_EXCEL_COLUMNS,
  MASTER_EXCEL_COLUMNS,
  type OrderExportRecord,
} from "./order-export";

const sampleOrders: OrderExportRecord[] = [
  {
    id: "ord-1",
    productName: "Gut Reset",
    quantity: 1,
    totalAmount: 1999,
    shippingAddress: "12 MG Road",
    shippingArea: "Indiranagar",
    shippingCity: "Bengaluru",
    shippingState: "Karnataka",
    shippingPincode: "560038",
    paymentMethod: "COD",
    tokenAmount: 500,
    status: "DISPATCHED",
    shipmentStatus: "IN_TRANSIT",
    courierName: "Delhivery",
    trackingNumber: "DLV123456",
    confirmedAt: "2026-12-22T06:00:00.000Z",
    dispatchedAt: "2026-12-22T09:00:00.000Z",
    createdAt: "2026-12-22T05:00:00.000Z",
    lead: {
      name: "Aarav Sharma",
      phone: "9876543210",
      city: "Bengaluru",
    },
    items: [{ productName: "Gut Reset", quantity: 1 }],
  },
  {
    id: "ord-2",
    productName: "Liver Care",
    quantity: 2,
    totalAmount: 2400,
    shippingAddress: "44 Park Street",
    shippingArea: null,
    shippingCity: "Kolkata",
    shippingState: "West Bengal",
    shippingPincode: "700016",
    paymentMethod: "PREPAID",
    tokenAmount: 0,
    status: "CONFIRMED",
    shipmentStatus: null,
    courierName: null,
    trackingNumber: null,
    confirmedAt: "2026-12-22T07:30:00.000Z",
    dispatchedAt: null,
    createdAt: "2026-12-22T07:00:00.000Z",
    lead: {
      name: "Priya Sen",
      phone: "9123456780",
      city: "Kolkata",
    },
    items: [{ productName: "Liver Care", quantity: 2 }],
  },
  {
    id: "ord-3",
    productName: "Digest Plus",
    quantity: 1,
    totalAmount: 1500,
    shippingAddress: "78 Civil Lines",
    shippingCity: "Jaipur",
    shippingState: "Rajasthan",
    shippingPincode: "302006",
    paymentMethod: "COD",
    tokenAmount: 0,
    status: "CONFIRMED",
    createdAt: "2026-12-22T08:00:00.000Z",
    lead: {
      name: "Rohit Verma",
      phone: "9988776655",
    },
  },
];

describe("order-export", () => {
  it("uses the exact column names for Dispatch, Confirmation, Logistics, and Master sheets", () => {
    expect(DISPATCH_EXCEL_COLUMNS).toEqual([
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
      "DOCKET ID",
      "COURIER",
    ]);

    expect(CONFIRMATION_EXCEL_COLUMNS).toEqual([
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
    ]);

    expect(LOGISTICS_EXCEL_COLUMNS).toEqual([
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
    ]);

    expect(MASTER_EXCEL_COLUMNS).toEqual([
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
      "DOCKET ID",
      "COURIER",
      "ORDER STATUS",
    ]);

    for (const [sheetType, expectedCols] of [
      ["dispatch", DISPATCH_EXCEL_COLUMNS],
      ["confirmation", CONFIRMATION_EXCEL_COLUMNS],
      ["logistics", LOGISTICS_EXCEL_COLUMNS],
      ["master", MASTER_EXCEL_COLUMNS],
    ] as const) {
      const buffer = createOrdersExcelBuffer(sampleOrders, { sheetType });
      const workbook = XLSX.read(buffer, { type: "buffer" });
      const sheet = workbook.Sheets[workbook.SheetNames[0]];
      const headerRow = XLSX.utils.sheet_to_json<string[]>(sheet, {
        header: 1,
      })[0];
      expect(headerRow).toEqual([...expectedCols]);
    }
  });

  it("maps Order details, ORDER STATUS, and payment amounts accurately per sheet", () => {
    const dispatchRows = buildOrderExcelRows(sampleOrders, "dispatch");
    expect(dispatchRows[0]).toMatchObject({
      NAME: "Aarav Sharma",
      "CUSTOMER NUMBER": "9876543210",
      ADDRESS: "12 MG Road, Indiranagar",
      DISTRICT: "Bengaluru",
      STATE: "Karnataka",
      "PIN CODE": "560038",
      "PAYMENT MODE": "COD",
      "PREPAID AMOUNT": 500,
      "COD AMOUNT": 1499,
      "DOCKET ID": "DLV123456",
      COURIER: "Delhivery",
      Order: "Gut Reset",
    });

    const confirmationRows = buildOrderExcelRows(sampleOrders, "confirmation");
    expect(confirmationRows[1]).toEqual({
      DATE: expect.any(String),
      NAME: "Priya Sen",
      "CUSTOMER NUMBER": "9123456780",
      ADDRESS: "44 Park Street",
      DISTRICT: "Kolkata",
      STATE: "West Bengal",
      "PIN CODE": "700016",
      "PAYMENT MODE": "PREPAID",
      "PREPAID AMOUNT": 2400,
      "COD AMOUNT": 0,
      Order: "Liver Care (×2)",
    });

    const logisticsRows = buildOrderExcelRows(sampleOrders, "logistics");
    expect(logisticsRows[0]).toMatchObject({
      NAME: "Aarav Sharma",
      "ORDER STATUS": "In Transit",
      Order: "Gut Reset",
    });
    expect(logisticsRows[1]).toMatchObject({
      NAME: "Priya Sen",
      "ORDER STATUS": "Confirmed",
      Order: "Liver Care (×2)",
    });
  });

  it("computes UTC day bounds for Asia/Kolkata", () => {
    const bounds = getDayBoundsUtc("2026-12-22", "Asia/Kolkata");
    expect(bounds).toEqual({
      startIso: "2026-12-21T18:30:00.000Z",
      endIso: "2026-12-22T18:30:00.000Z",
    });
  });

  it("groups bulk print slips 2 per page and displays product codes", () => {
    const html = buildOrderSlipsPrintHtml(sampleOrders, {
      perPage: 2,
      title: "EOD Slips",
    });
    const pageMatches = html.match(/<div class="print-page">/g) ?? [];
    const slipMatches = html.match(/<div class="slip">/g) ?? [];
    expect(pageMatches).toHaveLength(2);
    expect(slipMatches).toHaveLength(3);
    expect(html).toContain("Aarav Sharma");
    expect(html).toContain("Priya Sen");
    expect(html).toContain("Rohit Verma");
    expect(html).toContain("LC (×2)");
  });

  it("includes exactly 32 company products and resolves codes for print slips", () => {
    expect(LIFECHART_DEFAULT_PRODUCTS).toHaveLength(32);
    expect(resolveProductCode("SC - STOMACH CARE")).toBe("SC");
    expect(resolveProductCode("Mix Berry")).toBe("CM");
    expect(resolveProductCode("Chocolate Orange")).toBe("CO");
    expect(resolveProductCode("Peanut Butter")).toBe("CP");
    expect(resolveProductCode("Piles Care Capsules")).toBe("P(N)");
    expect(resolveProductCode("Piloease Cooling Comfort Spray")).toBe("PSpray(N)");
  });
});
