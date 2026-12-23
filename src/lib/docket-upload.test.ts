import { describe, expect, it } from "vitest";
import {
  extractDocketRows,
  matchDocketRows,
  normalizePhoneLast10,
  type ConfirmedOrderCandidate,
} from "./docket-upload";

describe("docket-upload helpers", () => {
  it("normalizes Indian phone numbers to last 10 digits", () => {
    expect(normalizePhoneLast10("+91 98765-43210")).toBe("9876543210");
    expect(normalizePhoneLast10("09876543210")).toBe("9876543210");
    expect(normalizePhoneLast10(7879455125)).toBe("7879455125");
  });

  it("extracts rows with 'dockit id', 'name', and 'phone no.' columns", () => {
    const { rows, docketColumnFound } = extractDocketRows([
      {
        "Dockit ID": "DCK-1001",
        Name: "Sanjay Chandrawanshi",
        "Phone No.": "+91 8757197882",
      },
      {
        "Dockit ID": "",
        Name: "Missing Docket",
        "Phone No.": "9999900001",
      },
    ]);

    expect(docketColumnFound).toBe(true);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({
      rowNumber: 2,
      docketId: "DCK-1001",
      name: "Sanjay Chandrawanshi",
      normalizedPhone: "8757197882",
    });
  });

  it("matches confirmed orders by phone and flags ambiguous/unmatched rows", () => {
    const candidates: ConfirmedOrderCandidate[] = [
      {
        id: "ord-1",
        leadName: "Sanjay Chandrawanshi",
        leadPhone: "+918757197882",
        productName: "UDrop",
        totalAmount: 1500,
        createdAt: "2026-12-15T10:00:00Z",
      },
      {
        id: "ord-2",
        leadName: "Repeat Customer",
        leadPhone: "9811122233",
        productName: "Product A",
        totalAmount: 900,
        createdAt: "2026-12-15T10:00:00Z",
      },
      {
        id: "ord-3",
        leadName: "Repeat Customer",
        leadPhone: "9811122233",
        productName: "Product B",
        totalAmount: 1200,
        createdAt: "2026-12-16T10:00:00Z",
      },
    ];

    const { rows } = extractDocketRows([
      { "dockit id": "DCK-1", name: "Sanjay", "phone no.": "8757197882" },
      { "dockit id": "DCK-2", name: "Repeat Customer", "phone no.": "9811122233" },
      { "dockit id": "DCK-3", name: "Unknown", "phone no.": "7000000000" },
    ]);

    const results = matchDocketRows(rows, candidates);
    expect(results[0].status).toBe("MATCHED");
    expect(results[0].matchedOrder?.id).toBe("ord-1");
    expect(results[1].status).toBe("AMBIGUOUS");
    expect(results[1].candidates).toHaveLength(2);
    expect(results[2].status).toBe("UNMATCHED");
  });

  it("handles CUSTOMER NUMBER, ALTRENTE NUMBER, and DOCKET I'D columns", () => {
    const candidates: ConfirmedOrderCandidate[] = [
      {
        id: "ord-10",
        leadName: "SANJAY CHANDRAWANSHI",
        leadPhone: "8757197882",
        productName: "UDrop",
        totalAmount: 1500,
        createdAt: "2026-12-15T10:00:00Z",
      },
      {
        id: "ord-11",
        leadName: "ALT MATCH",
        leadPhone: "9304946064",
        productName: "SC",
        totalAmount: 1200,
        createdAt: "2026-12-15T10:00:00Z",
      },
    ];

    const { rows, docketColumnFound } = extractDocketRows([
      {
        DATE: "15 Dec, 2026",
        NAME: "SANJAY CHANDRAWANSHI",
        "CUSTOMER NUMBER": "8757197882",
        "ALTRENTE NUMBER": "9304946064",
        "DELIVERY TEAM NUMBER": "8929520660",
        ADDRESS: "DAK BUNGALA",
        DISTRICT: "PATNA",
        STATE: "BIHAR",
        "PIN CODE ": "800001",
        "PAYMENT MODE": "COD",
        "PREPAID AMOUNT": "",
        "COD AMOUNT": 1500,
        "BOX WEIGHT": "0.5",
        "DOCKET I'D": "UDR998877",
        COURIER: "Delhivery",
      },
      {
        DATE: "15 Dec, 2026",
        NAME: "ALT MATCH",
        "CUSTOMER NUMBER": "7000000001",
        "ALTRENTE NUMBER": "9304946064",
        "DELIVERY TEAM NUMBER": "8929520660",
        "DOCKET I'D": "UDR998878",
      },
    ]);

    expect(docketColumnFound).toBe(true);
    const results = matchDocketRows(rows, candidates);
    expect(results[0].status).toBe("MATCHED");
    expect(results[0].docketId).toBe("UDR998877");
    expect(results[0].courier).toBe("Delhivery");
    expect(results[0].matchedOrder?.id).toBe("ord-10");
    expect(results[1].status).toBe("MATCHED");
    expect(results[1].docketId).toBe("UDR998878");
    expect(results[1].matchedOrder?.id).toBe("ord-11");
  });

  it("does not assign a docket to a different customer sharing the same phone number", () => {
    const candidates: ConfirmedOrderCandidate[] = [
      {
        id: "ord-priya",
        leadName: "Priya Verma",
        leadPhone: "9811122233",
        productName: "Product A",
        totalAmount: 999,
        createdAt: "2026-12-15T10:00:00Z",
      },
      {
        id: "ord-rahul",
        leadName: "Rahul Sharma",
        leadPhone: "9822233344",
        productName: "Product B",
        totalAmount: 1199,
        createdAt: "2026-12-15T10:00:00Z",
      },
      {
        id: "ord-amit",
        leadName: "Amit Patel",
        leadPhone: "9822233344",
        productName: "Product C",
        totalAmount: 799,
        createdAt: "2026-12-16T10:00:00Z",
      },
    ];

    const { rows } = extractDocketRows([
      { "Dockit ID": "DCK-WRONG", Name: "Rahul Sharma", "Phone No.": "9811122233" },
      { "Dockit ID": "DCK-RIGHT", Name: "Amit Patel", "Phone No.": "9822233344" },
    ]);

    const results = matchDocketRows(rows, candidates);
    expect(results[0].status).toBe("UNMATCHED");
    expect(results[0].matchedOrder).toBeUndefined();
    expect(results[0].reason).toContain("Priya Verma");
    expect(results[1].status).toBe("MATCHED");
    expect(results[1].matchedOrder?.id).toBe("ord-amit");
  });

  it("ignores orders that already have an existing docket/tracking number", () => {
    const candidates: ConfirmedOrderCandidate[] = [
      {
        id: "ord-already-has-docket",
        leadName: "Rahul Sharma",
        leadPhone: "9811122233",
        productName: "Product A",
        totalAmount: 999,
        status: "DISPATCHED",
        createdAt: "2026-12-15T10:00:00Z",
        existingTrackingNumber: "AWB-OLD-123",
      },
      {
        id: "ord-needs-docket",
        leadName: "Rahul Sharma",
        leadPhone: "9811122233",
        productName: "Product B",
        totalAmount: 1199,
        status: "CONFIRMED",
        createdAt: "2026-12-16T10:00:00Z",
        existingTrackingNumber: null,
      },
    ];

    const { rows } = extractDocketRows([
      { "Dockit ID": "DCK-NEW-456", Name: "Rahul Sharma", "Phone No.": "9811122233" },
    ]);

    const results = matchDocketRows(rows, candidates);
    expect(results[0].status).toBe("MATCHED");
    expect(results[0].matchedOrder?.id).toBe("ord-needs-docket");
  });
});
