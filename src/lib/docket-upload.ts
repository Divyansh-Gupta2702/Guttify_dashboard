export interface ParsedDocketRow {
  rowNumber: number;
  docketId: string;
  name: string;
  phone: string;
  normalizedPhone: string;
  alternatePhone?: string;
  normalizedAlternatePhone?: string;
  courier?: string;
  orderId?: string;
}

export interface ConfirmedOrderCandidate {
  id: string;
  leadName: string;
  leadPhone: string;
  productName: string;
  totalAmount: number;
  status?: string;
  createdAt: string;
  existingTrackingNumber?: string | null;
}

export type DocketMatchStatus =
  | "MATCHED"
  | "AMBIGUOUS"
  | "UNMATCHED"
  | "MISSING_DOCKET";

export interface DocketMatchResult {
  rowNumber: number;
  docketId: string;
  name: string;
  phone: string;
  courier?: string;
  status: DocketMatchStatus;
  reason?: string;
  matchedOrder?: ConfirmedOrderCandidate;
  candidates?: ConfirmedOrderCandidate[];
}

function normalizeHeader(header: string): string {
  return header
    .trim()
    .toLowerCase()
    .replace(/['’]+/g, "")
    .replace(/[._\-/]+/g, " ")
    .replace(/\s+/g, " ");
}

const CANONICAL_COURIERS: Record<string, string> = {
  shiprocket: "Shiprocket",
  dtdc: "DTDC",
  speedpost: "Speedpost",
  delhivery: "Delhivery",
};

export function normalizeCourierPartner(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, "");
  return CANONICAL_COURIERS[cleaned] ?? null;
}

function normalizeName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function namesCompatible(a: string, b: string): boolean {
  const normA = normalizeName(a);
  const normB = normalizeName(b);
  if (!normA || !normB) return true;
  if (normA === normB) return true;

  const tokensA = normA.split(" ").filter(Boolean);
  const tokensB = normB.split(" ").filter(Boolean);
  const [smaller, larger] =
    tokensA.length <= tokensB.length ? [tokensA, tokensB] : [tokensB, tokensA];
  const largerSet = new Set(larger);
  return smaller.every((token) => largerSet.has(token));
}

/**
 * Extracts digits and returns the last 10 digits for Indian mobile matching.
 */
export function normalizePhoneLast10(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  const str =
    typeof raw === "number" && Number.isFinite(raw)
      ? Math.trunc(raw).toString()
      : String(raw).trim();
  const digits = str.replace(/\D/g, "");
  if (!digits) return "";
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function findColumnKey(
  headers: string[],
  exactAliases: string[],
  partialAliases: string[] = []
): string | null {
  const normalizedMap = new Map<string, string>();
  for (const h of headers) {
    normalizedMap.set(normalizeHeader(h), h);
  }

  for (const alias of exactAliases) {
    const found = normalizedMap.get(alias);
    if (found) return found;
  }

  for (const h of headers) {
    const norm = normalizeHeader(h);
    if (partialAliases.some((alias) => norm.includes(alias))) {
      return h;
    }
  }

  return null;
}

/**
 * Normalizes raw spreadsheet JSON records into structured docket rows.
 */
export function extractDocketRows(
  records: Array<Record<string, unknown>>
): {
  rows: ParsedDocketRow[];
  docketColumnFound: boolean;
} {
  if (records.length === 0) {
    return { rows: [], docketColumnFound: false };
  }

  const headerSet = new Set<string>();
  for (const rec of records) {
    for (const key of Object.keys(rec)) {
      headerSet.add(key);
    }
  }
  const headers = Array.from(headerSet);

  const docketKey = findColumnKey(
    headers,
    [
      "dockit id",
      "docket id",
      "dockit no",
      "docket no",
      "dockit number",
      "docket number",
      "dockit",
      "docket",
      "awb",
      "awb no",
      "awb number",
      "tracking number",
      "tracking no",
      "tracking id",
      "waybill",
    ],
    ["dockit", "docket", "awb", "tracking"]
  );

  const phoneKey = findColumnKey(
    headers,
    [
      "customer number",
      "customer no",
      "customer phone",
      "customer mobile",
      "phone",
      "phone no",
      "phone number",
      "mobile",
      "mobile no",
      "mobile number",
      "contact",
      "contact no",
      "contact number",
      "whatsapp",
    ],
    ["customer number", "phone", "mobile", "contact"]
  );

  const alternatePhoneKey = findColumnKey(headers, [
    "altrente number",
    "alternate number",
    "alternate no",
    "alternate phone",
    "alt number",
    "alt no",
    "alt phone",
  ]);

  const nameKey = findColumnKey(
    headers,
    [
      "name",
      "customer name",
      "patient name",
      "lead name",
      "consignee",
      "consignee name",
      "full name",
    ],
    ["name", "consignee"]
  );

  const orderIdKey = findColumnKey(headers, ["order id", "orderid"]);
  const courierKey = findColumnKey(
    headers,
    ["courier", "courier partner", "courier name"],
    ["courier"]
  );

  if (!docketKey) {
    return { rows: [], docketColumnFound: false };
  }

  const rows: ParsedDocketRow[] = [];
  records.forEach((rec, index) => {
    const rawDocket = rec[docketKey];
    const docketId =
      rawDocket === null || rawDocket === undefined
        ? ""
        : String(rawDocket).trim();
    const rawPhone = phoneKey ? rec[phoneKey] : "";
    const phone =
      rawPhone === null || rawPhone === undefined
        ? ""
        : typeof rawPhone === "number" && Number.isFinite(rawPhone)
          ? Math.trunc(rawPhone).toString()
          : String(rawPhone).trim();
    const rawAltPhone = alternatePhoneKey ? rec[alternatePhoneKey] : "";
    const alternatePhone =
      rawAltPhone === null || rawAltPhone === undefined
        ? ""
        : typeof rawAltPhone === "number" && Number.isFinite(rawAltPhone)
          ? Math.trunc(rawAltPhone).toString()
          : String(rawAltPhone).trim();
    const rawName = nameKey ? rec[nameKey] : "";
    const name =
      rawName === null || rawName === undefined ? "" : String(rawName).trim();
    const rawOrderId = orderIdKey ? rec[orderIdKey] : "";
    const orderId =
      rawOrderId === null || rawOrderId === undefined
        ? undefined
        : String(rawOrderId).trim() || undefined;
    const rawCourier = courierKey ? rec[courierKey] : "";
    const courier =
      rawCourier === null || rawCourier === undefined
        ? undefined
        : String(rawCourier).trim() || undefined;

    if (!docketId && !phone && !alternatePhone && !name && !orderId) return;

    rows.push({
      rowNumber: index + 2,
      docketId,
      name,
      phone,
      normalizedPhone: normalizePhoneLast10(rawPhone),
      alternatePhone: alternatePhone || undefined,
      normalizedAlternatePhone: normalizePhoneLast10(rawAltPhone) || undefined,
      courier,
      orderId,
    });
  });

  return { rows, docketColumnFound: true };
}

/**
 * Matches parsed spreadsheet rows against CONFIRMED orders.
 */
export function matchDocketRows(
  rows: ParsedDocketRow[],
  candidates: ConfirmedOrderCandidate[]
): DocketMatchResult[] {
  const byId = new Map<string, ConfirmedOrderCandidate>();
  const byPhone = new Map<string, ConfirmedOrderCandidate[]>();
  const byName = new Map<string, ConfirmedOrderCandidate[]>();

  for (const order of candidates) {
    if (order.existingTrackingNumber?.trim()) continue;
    byId.set(order.id, order);
    const normPhone = normalizePhoneLast10(order.leadPhone);
    if (normPhone) {
      const list = byPhone.get(normPhone) ?? [];
      list.push(order);
      byPhone.set(normPhone, list);
    }
    const normName = normalizeName(order.leadName);
    if (normName) {
      const list = byName.get(normName) ?? [];
      list.push(order);
      byName.set(normName, list);
    }
  }

  return rows.map((row) => {
    if (!row.docketId) {
      return {
        rowNumber: row.rowNumber,
        docketId: "",
        name: row.name,
        phone: row.phone,
        courier: row.courier,
        status: "MISSING_DOCKET",
        reason: "Empty Dockit ID in row.",
      };
    }

    if (row.orderId && byId.has(row.orderId)) {
      return {
        rowNumber: row.rowNumber,
        docketId: row.docketId,
        name: row.name,
        phone: row.phone,
        courier: row.courier,
        status: "MATCHED",
        matchedOrder: byId.get(row.orderId),
      };
    }

    let matches: ConfirmedOrderCandidate[] = [];
    let nameMismatchReason: string | undefined;

    const filterByRowName = (
      candidatesForPhone: ConfirmedOrderCandidate[]
    ): ConfirmedOrderCandidate[] => {
      if (!row.name || candidatesForPhone.length === 0) {
        return candidatesForPhone;
      }
      const compatible = candidatesForPhone.filter((m) =>
        namesCompatible(row.name, m.leadName)
      );
      if (compatible.length === 0) {
        nameMismatchReason = `Phone matches order for "${candidatesForPhone[0].leadName}", not "${row.name}".`;
      }
      return compatible;
    };

    if (row.normalizedPhone.length >= 10) {
      matches = filterByRowName(byPhone.get(row.normalizedPhone) ?? []);
    }

    // Fallback to alternate number (e.g. ALTRENTE NUMBER) if primary phone did not match
    if (
      matches.length === 0 &&
      row.normalizedAlternatePhone &&
      row.normalizedAlternatePhone.length >= 10
    ) {
      matches = filterByRowName(byPhone.get(row.normalizedAlternatePhone) ?? []);
    }

    // Narrow multiple phone matches by exact name if available
    if (matches.length > 1 && row.name) {
      const rowNormName = normalizeName(row.name);
      const exactMatches = matches.filter(
        (m) => normalizeName(m.leadName) === rowNormName
      );
      if (exactMatches.length > 0) {
        matches = exactMatches;
      }
    }

    // Fallback to exact name match only if no phone was provided
    if (matches.length === 0 && !row.normalizedPhone && row.name) {
      matches = byName.get(normalizeName(row.name)) ?? [];
    }

    if (matches.length === 1) {
      return {
        rowNumber: row.rowNumber,
        docketId: row.docketId,
        name: row.name,
        phone: row.phone,
        courier: row.courier,
        status: "MATCHED",
        matchedOrder: matches[0],
      };
    }

    if (matches.length > 1) {
      return {
        rowNumber: row.rowNumber,
        docketId: row.docketId,
        name: row.name,
        phone: row.phone,
        courier: row.courier,
        status: "AMBIGUOUS",
        reason: `Multiple confirmed orders (${matches.length}) match this customer.`,
        candidates: matches,
      };
    }

    return {
      rowNumber: row.rowNumber,
      docketId: row.docketId,
      name: row.name,
      phone: row.phone,
      courier: row.courier,
      status: "UNMATCHED",
      reason: nameMismatchReason ?? "No matching confirmed order found.",
    };
  });
}
