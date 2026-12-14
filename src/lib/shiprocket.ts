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
  areas?: string[];
  city?: string | null;
  state?: string | null;
  message: string;
  cached?: boolean;
}

let pincodeAreasColumnEnsured = false;

async function ensurePincodeAreasColumn() {
  if (pincodeAreasColumnEnsured) return;
  await query(`ALTER TABLE "PincodeCache" ADD COLUMN IF NOT EXISTS "areas" JSONB`).catch(
    () => {}
  );
  pincodeAreasColumnEnsured = true;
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

  const creds = await resolveShiprocketCredentials();
  if (!creds) {
    const indiaPost = await lookupPincodeData(pincode);
    return {
      valid: false,
      configured: false,
      pincode,
      area: indiaPost.area,
      areas: indiaPost.areas,
      message:
        "Shiprocket is not configured yet. Ask a Manager to connect Shiprocket in Settings.",
    };
  }

  await ensurePincodeAreasColumn();

  // Check 30-day pincode cache before calling external APIs
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const cachedRow = await queryOne<{
    pincode: string;
    valid: boolean;
    city: string | null;
    state: string | null;
    area: string | null;
    areas: string[] | null;
    message: string;
    checkedAt: Date;
  }>(
    `SELECT "pincode", "valid", "city", "state", "area", "areas", "message", "checkedAt" FROM "PincodeCache" WHERE "pincode" = $1`,
    [pincode]
  );
  if (
    cachedRow &&
    Date.now() - cachedRow.checkedAt.getTime() < thirtyDaysMs
  ) {
    let area = cachedRow.area;
    let areas = Array.isArray(cachedRow.areas) ? cachedRow.areas : [];
    if (cachedRow.valid && cachedRow.areas === null) {
      const indiaPost = await lookupPincodeData(pincode);
      area = area || indiaPost.area;
      areas = indiaPost.areas;
      if (area || areas.length > 0) {
        await query(
          `UPDATE "PincodeCache" SET "area" = $1, "areas" = $2::jsonb WHERE "pincode" = $3`,
          [area, JSON.stringify(areas), pincode]
        ).catch(() => {});
      }
    } else if (area && areas.length === 0) {
      areas = [area];
    }
    return {
      valid: cachedRow.valid,
      configured: true,
      pincode,
      area,
      areas,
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

  interface ShiprocketServiceabilityPayload {
    status?: number;
    message?: string;
    data?: {
      available_courier_companies?: Array<{
        city?: string;
        state?: string;
      }>;
    };
  }

  let res: Response | null = null;
  let payload: ShiprocketServiceabilityPayload | null = null;

  try {
    let token = await getValidToken(creds, false);
    res = await queryCheck(token);

    if (res.status === 401) {
      token = await getValidToken(creds, true);
      res = await queryCheck(token);
    }

    payload = (await res.json().catch(() => ({}))) as ShiprocketServiceabilityPayload;
  } catch {
    res = null;
    payload = null;
  }

  const companies = payload?.data?.available_courier_companies ?? [];
  if (res?.ok && Array.isArray(companies) && companies.length > 0) {
    const first = companies[0];
    const indiaPost = await lookupPincodeData(pincode);
    const city = first?.city ?? indiaPost.city ?? null;
    const state = first?.state ?? indiaPost.state ?? null;
    const area = indiaPost.area;
    const areas = indiaPost.areas;
    const message =
      city || state
        ? `Valid pincode (${[city, state].filter(Boolean).join(", ")})`
        : "Valid pincode";

    await query(
      `INSERT INTO "PincodeCache" ("pincode", "valid", "city", "state", "area", "areas", "message", "checkedAt")
       VALUES ($1, true, $2, $3, $4, $5::jsonb, $6, NOW())
       ON CONFLICT ("pincode") DO UPDATE
       SET "valid" = true, "city" = EXCLUDED."city", "state" = EXCLUDED."state", "area" = EXCLUDED."area", "areas" = EXCLUDED."areas", "message" = EXCLUDED."message", "checkedAt" = NOW()`,
      [pincode, city, state, area, JSON.stringify(areas), message]
    ).catch(() => {});

    return {
      valid: true,
      configured: true,
      pincode,
      area,
      areas,
      city,
      state,
      message,
    };
  }

  // Shiprocket failed or had no serviceable couriers — re-verify using India Post API
  const indiaPost = await lookupPincodeData(pincode);
  if (indiaPost.valid) {
    const { city, state, area, areas } = indiaPost;
    const message =
      city || state
        ? `Valid pincode (${[city, state].filter(Boolean).join(", ")}) — verified via India Post`
        : "Valid pincode — verified via India Post";

    await query(
      `INSERT INTO "PincodeCache" ("pincode", "valid", "city", "state", "area", "areas", "message", "checkedAt")
       VALUES ($1, true, $2, $3, $4, $5::jsonb, $6, NOW())
       ON CONFLICT ("pincode") DO UPDATE
       SET "valid" = true, "city" = EXCLUDED."city", "state" = EXCLUDED."state", "area" = EXCLUDED."area", "areas" = EXCLUDED."areas", "message" = EXCLUDED."message", "checkedAt" = NOW()`,
      [pincode, city, state, area, JSON.stringify(areas), message]
    ).catch(() => {});

    return {
      valid: true,
      configured: true,
      pincode,
      area,
      areas,
      city,
      state,
      message,
    };
  }

  const invalidMessage =
    payload?.message || "Invalid pincode — not found in Shiprocket or India Post.";

  // Cache definitive invalid responses (4xx or empty courier list on 200),
  // but do not cache transient 5xx/401/network errors.
  if (
    res &&
    (res.ok || (res.status >= 400 && res.status < 500 && res.status !== 401 && res.status !== 429))
  ) {
    await query(
      `INSERT INTO "PincodeCache" ("pincode", "valid", "city", "state", "area", "areas", "message", "checkedAt")
       VALUES ($1, false, NULL, NULL, NULL, '[]'::jsonb, $2, NOW())
       ON CONFLICT ("pincode") DO UPDATE
       SET "valid" = false, "city" = NULL, "state" = NULL, "area" = NULL, "areas" = '[]'::jsonb, "message" = EXCLUDED."message", "checkedAt" = NOW()`,
      [pincode, invalidMessage]
    ).catch(() => {});
  }

  return {
    valid: false,
    configured: true,
    pincode,
    area: null,
    areas: [],
    message: invalidMessage,
  };
}

async function lookupPincodeData(
  pincode: string
): Promise<{
  valid: boolean;
  area: string | null;
  areas: string[];
  city: string | null;
  state: string | null;
}> {
  try {
    const response = await fetch(
      `https://api.postalpincode.in/pincode/${encodeURIComponent(pincode)}`,
      {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: AbortSignal.timeout(5_000),
      }
    );
    if (!response.ok) {
      return { valid: false, area: null, areas: [], city: null, state: null };
    }
    const payload = (await response.json()) as Array<{
      Status?: string;
      PostOffice?: Array<{
        Name?: string;
        DeliveryStatus?: string;
        District?: string;
        State?: string;
      }> | null;
    }>;
    const offices = payload?.[0]?.Status?.toLowerCase() === "success"
      ? payload[0].PostOffice ?? []
      : [];
    if (offices.length === 0) {
      return { valid: false, area: null, areas: [], city: null, state: null };
    }
    const deliveryNames: string[] = [];
    const otherNames: string[] = [];
    const seen = new Set<string>();
    let city: string | null = null;
    let state: string | null = null;
    for (const office of offices) {
      if (!city && office.District?.trim()) city = office.District.trim();
      if (!state && office.State?.trim()) state = office.State.trim();
      const name = office.Name?.trim();
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      if (office.DeliveryStatus?.toLowerCase() === "delivery") {
        deliveryNames.push(name);
      } else {
        otherNames.push(name);
      }
    }
    const areas = [...deliveryNames, ...otherNames];
    return {
      valid: true,
      area: areas[0] ?? null,
      areas,
      city,
      state,
    };
  } catch {
    return { valid: false, area: null, areas: [], city: null, state: null };
  }
}
