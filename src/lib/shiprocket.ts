import { decryptSecret, encryptSecret } from "./crypto";
import { query, queryOne } from "./db";

const SHIPROCKET_BASE = "https://apiv2.shiprocket.in/v1/external";
const SHIPROCKET_TIMEOUT_MS = 10_000;

let tokenRefreshInFlight: Promise<string> | null = null;

export function isValidIndianPincodeFormat(pincode: string): boolean {
  return /^[1-9][0-9]{5}$/.test(pincode.trim());
}

export interface PincodeValidationResult {
  valid: boolean;
  configured: boolean;
  pincode: string;
  area?: string | null;
  city?: string | null;
  state?: string | null;
  message: string;
  cached?: boolean;
}

async function authenticateShiprocket(
  email: string,
  password: string
): Promise<string> {
  const res = await fetch(`${SHIPROCKET_BASE}/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: email.trim(), password }),
    cache: "no-store",
    signal: AbortSignal.timeout(SHIPROCKET_TIMEOUT_MS),
  });

  const data = (await res.json().catch(() => ({}))) as {
    token?: string;
    message?: string;
  };

  if (!res.ok || !data.token) {
    throw new Error(
      data.message || `Shiprocket login failed (HTTP ${res.status})`
    );
  }

  return data.token;
}

export async function connectShiprocket(params: {
  email: string;
  password: string;
  pickupPostcode: string;
}): Promise<{ email: string; pickupPostcode: string }> {
  const cleanPickup = params.pickupPostcode.trim();
  if (!isValidIndianPincodeFormat(cleanPickup)) {
    throw new Error("Pickup pincode must be a valid 6-digit Indian pincode.");
  }

  const token = await authenticateShiprocket(params.email, params.password);
  const encryptedPassword = encryptSecret(params.password);
  const encryptedToken = encryptSecret(token);

  await query(
    `INSERT INTO "ShiprocketConfig" ("id", "email", "password", "pickupPostcode", "token", "tokenFetchedAt", "updatedAt")
     VALUES (1, $1, $2, $3, $4, NOW(), NOW())
     ON CONFLICT ("id") DO UPDATE
     SET "email" = EXCLUDED."email",
         "password" = EXCLUDED."password",
         "pickupPostcode" = EXCLUDED."pickupPostcode",
         "token" = EXCLUDED."token",
         "tokenFetchedAt" = NOW(),
         "updatedAt" = NOW()`,
    [params.email.trim(), encryptedPassword, cleanPickup, encryptedToken]
  );

  return {
    email: params.email.trim(),
    pickupPostcode: cleanPickup,
  };
}

async function resolveShiprocketCredentials(): Promise<{
  email: string;
  password: string;
  pickupPostcode: string;
  token: string | null;
  tokenFetchedAt: Date | null;
} | null> {
  const row = await queryOne<{
    id: number;
    email: string | null;
    password: string | null;
    pickupPostcode: string;
    token: string | null;
    tokenFetchedAt: Date | null;
  }>(`SELECT "id", "email", "password", "pickupPostcode", "token", "tokenFetchedAt" FROM "ShiprocketConfig" WHERE "id" = 1`);

  const envEmail = process.env.SHIPROCKET_EMAIL?.trim() || "";
  const envPassword = process.env.SHIPROCKET_PASSWORD || "";
  const envPickup = process.env.SHIPROCKET_PICKUP_POSTCODE?.trim() || "";

  const decryptedToken = decryptSecret(row?.token);

  if (envEmail && envPassword) {
    const tokenMatchesEnv = row?.email?.trim() === envEmail;
    return {
      email: envEmail,
      password: envPassword,
      pickupPostcode: envPickup || row?.pickupPostcode?.trim() || "110030",
      token: tokenMatchesEnv ? decryptedToken : null,
      tokenFetchedAt: tokenMatchesEnv ? row?.tokenFetchedAt ?? null : null,
    };
  }

  const email = row?.email?.trim() || "";
  const password = decryptSecret(row?.password) || "";
  const pickupPostcode = row?.pickupPostcode?.trim() || envPickup || "110030";

  if (!email || !password) {
    return null;
  }

  return {
    email,
    password,
    pickupPostcode,
    token: decryptedToken,
    tokenFetchedAt: row?.tokenFetchedAt ?? null,
  };
}

async function getValidToken(
  creds: NonNullable<Awaited<ReturnType<typeof resolveShiprocketCredentials>>>,
  forceRefresh = false
): Promise<string> {
  const eightDaysMs = 8 * 24 * 60 * 60 * 1000;
  const isFresh =
    !forceRefresh &&
    creds.token &&
    creds.tokenFetchedAt &&
    Date.now() - creds.tokenFetchedAt.getTime() < eightDaysMs;

  if (isFresh && creds.token) {
    return creds.token;
  }

  if (tokenRefreshInFlight) {
    return tokenRefreshInFlight;
  }

  tokenRefreshInFlight = (async () => {
    try {
      const token = await authenticateShiprocket(creds.email, creds.password);
      const encryptedToken = encryptSecret(token);
      await query(
        `INSERT INTO "ShiprocketConfig" ("id", "email", "password", "pickupPostcode", "token", "tokenFetchedAt", "updatedAt")
         VALUES (1, $1, $2, $3, $4, NOW(), NOW())
         ON CONFLICT ("id") DO UPDATE
         SET "email" = EXCLUDED."email",
             "pickupPostcode" = EXCLUDED."pickupPostcode",
             "token" = EXCLUDED."token",
             "tokenFetchedAt" = NOW(),
             "updatedAt" = NOW()`,
        [creds.email, encryptSecret(creds.password), creds.pickupPostcode, encryptedToken]
      );
      return token;
    } finally {
      tokenRefreshInFlight = null;
    }
  })();

  return tokenRefreshInFlight;
}

/**
 * Validates whether a delivery pincode exists/is valid in Shiprocket without
 * surfacing COD/prepaid serviceability details.
 */
export async function validatePincodeWithShiprocket(
  rawPincode: string
): Promise<PincodeValidationResult> {
  const pincode = rawPincode.trim();

  if (!isValidIndianPincodeFormat(pincode)) {
    return {
      valid: false,
      configured: true,
      pincode,
      message: "Enter a valid 6-digit Indian pincode.",
    };
  }

  const areaLookup = lookupPincodeArea(pincode);
  const creds = await resolveShiprocketCredentials();
  if (!creds) {
    return {
      valid: false,
      configured: false,
      pincode,
      area: await areaLookup,
      message:
        "Shiprocket is not configured yet. Ask a Manager to connect Shiprocket in Settings.",
    };
  }

  // Check 30-day SQLite pincode cache before calling Shiprocket API
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const cachedRow = await queryOne<{
    pincode: string;
    valid: boolean;
    city: string | null;
    state: string | null;
    area: string | null;
    message: string;
    checkedAt: Date;
  }>(
    `SELECT "pincode", "valid", "city", "state", "area", "message", "checkedAt" FROM "PincodeCache" WHERE "pincode" = $1`,
    [pincode]
  );
  if (
    cachedRow &&
    Date.now() - cachedRow.checkedAt.getTime() < thirtyDaysMs
  ) {
    const area = cachedRow.area || (await areaLookup);
    if (area && !cachedRow.area) {
      await query(
        `UPDATE "PincodeCache" SET "area" = $1 WHERE "pincode" = $2`,
        [area, pincode]
      ).catch(() => {});
    }
    return {
      valid: cachedRow.valid,
      configured: true,
      pincode,
      area,
      city: cachedRow.city,
      state: cachedRow.state,
      message: cachedRow.message,
      cached: true,
    };
  }

  const queryCheck = async (token: string) => {
    const url = new URL(`${SHIPROCKET_BASE}/courier/serviceability/`);
    url.searchParams.set("pickup_postcode", creds.pickupPostcode);
    url.searchParams.set("delivery_postcode", pincode);
    url.searchParams.set("weight", "0.5");
    url.searchParams.set("cod", "0");

    return fetch(url.toString(), {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(SHIPROCKET_TIMEOUT_MS),
    });
  };

  let token = await getValidToken(creds, false);
  let res = await queryCheck(token);

  if (res.status === 401) {
    token = await getValidToken(creds, true);
    res = await queryCheck(token);
  }

  const payload = (await res.json().catch(() => ({}))) as {
    status?: number;
    message?: string;
    data?: {
      available_courier_companies?: Array<{
        city?: string;
        state?: string;
      }>;
    };
  };

  const companies = payload?.data?.available_courier_companies ?? [];
  if (res.ok && Array.isArray(companies) && companies.length > 0) {
    const first = companies[0];
    const city = first?.city ?? null;
    const state = first?.state ?? null;
    const area = await areaLookup;
    const message =
      city || state
        ? `Valid pincode (${[city, state].filter(Boolean).join(", ")})`
        : "Valid pincode";

    await query(
      `INSERT INTO "PincodeCache" ("pincode", "valid", "city", "state", "area", "message", "checkedAt")
       VALUES ($1, true, $2, $3, $4, $5, NOW())
       ON CONFLICT ("pincode") DO UPDATE
       SET "valid" = true, "city" = EXCLUDED."city", "state" = EXCLUDED."state", "area" = EXCLUDED."area", "message" = EXCLUDED."message", "checkedAt" = NOW()`,
      [pincode, city, state, area, message]
    ).catch(() => {});

    return {
      valid: true,
      configured: true,
      pincode,
      area,
      city,
      state,
      message,
    };
  }

  const invalidMessage =
    payload?.message || "Invalid pincode — not found in Shiprocket.";

  // Cache definitive invalid responses (4xx or empty courier list on 200),
  // but do not cache transient 5xx/401 server errors.
  if (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 429)) {
    await query(
      `INSERT INTO "PincodeCache" ("pincode", "valid", "city", "state", "area", "message", "checkedAt")
       VALUES ($1, false, NULL, NULL, NULL, $2, NOW())
       ON CONFLICT ("pincode") DO UPDATE
       SET "valid" = false, "city" = NULL, "state" = NULL, "area" = NULL, "message" = EXCLUDED."message", "checkedAt" = NOW()`,
      [pincode, invalidMessage]
    ).catch(() => {});
  }

  return {
    valid: false,
    configured: true,
    pincode,
    area: await areaLookup,
    message: invalidMessage,
  };
}

async function lookupPincodeArea(pincode: string): Promise<string | null> {
  try {
    const response = await fetch(
      `https://api.postalpincode.in/pincode/${encodeURIComponent(pincode)}`,
      {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      }
    );
    if (!response.ok) return null;
    const payload = (await response.json()) as Array<{
      Status?: string;
      PostOffice?: Array<{ Name?: string; DeliveryStatus?: string }> | null;
    }>;
    const offices = payload?.[0]?.Status?.toLowerCase() === "success"
      ? payload[0].PostOffice ?? []
      : [];
    const selected = offices.find(
      (office) => office.DeliveryStatus?.toLowerCase() === "delivery" && office.Name
    ) ?? offices.find((office) => office.Name);
    return selected?.Name?.trim() || null;
  } catch {
    return null;
  }
}
