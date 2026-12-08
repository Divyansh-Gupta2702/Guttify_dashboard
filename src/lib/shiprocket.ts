import { prisma } from "./prisma";

const SHIPROCKET_BASE = "https://apiv2.shiprocket.in/v1/external";

export function isValidIndianPincodeFormat(pincode: string): boolean {
  return /^[1-9][0-9]{5}$/.test(pincode.trim());
}

export interface PincodeValidationResult {
  valid: boolean;
  configured: boolean;
  pincode: string;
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

  await prisma.shiprocketConfig.upsert({
    where: { id: 1 },
    update: {
      email: params.email.trim(),
      password: params.password,
      pickupPostcode: cleanPickup,
      token,
      tokenFetchedAt: new Date(),
    },
    create: {
      id: 1,
      email: params.email.trim(),
      password: params.password,
      pickupPostcode: cleanPickup,
      token,
      tokenFetchedAt: new Date(),
    },
  });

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
  const row = await prisma.shiprocketConfig.findUnique({ where: { id: 1 } });

  const envEmail = process.env.SHIPROCKET_EMAIL?.trim() || "";
  const envPassword = process.env.SHIPROCKET_PASSWORD || "";
  const envPickup = process.env.SHIPROCKET_PICKUP_POSTCODE?.trim() || "";

  if (envEmail && envPassword) {
    const tokenMatchesEnv = row?.email?.trim() === envEmail;
    return {
      email: envEmail,
      password: envPassword,
      pickupPostcode: envPickup || row?.pickupPostcode?.trim() || "110030",
      token: tokenMatchesEnv ? row?.token ?? null : null,
      tokenFetchedAt: tokenMatchesEnv ? row?.tokenFetchedAt ?? null : null,
    };
  }

  const email = row?.email?.trim() || "";
  const password = row?.password || "";
  const pickupPostcode = row?.pickupPostcode?.trim() || envPickup || "110030";

  if (!email || !password) {
    return null;
  }

  return {
    email,
    password,
    pickupPostcode,
    token: row?.token ?? null,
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

  const token = await authenticateShiprocket(creds.email, creds.password);
  await prisma.shiprocketConfig.upsert({
    where: { id: 1 },
    update: {
      email: creds.email,
      pickupPostcode: creds.pickupPostcode,
      token,
      tokenFetchedAt: new Date(),
    },
    create: {
      id: 1,
      email: creds.email,
      password: creds.password,
      pickupPostcode: creds.pickupPostcode,
      token,
      tokenFetchedAt: new Date(),
    },
  });
  return token;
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
    return {
      valid: false,
      configured: false,
      pincode,
      message:
        "Shiprocket is not configured yet. Ask a Manager to connect Shiprocket in Settings.",
    };
  }

  // Check 30-day SQLite pincode cache before calling Shiprocket API
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;
  const cachedRow = await prisma.pincodeCache.findUnique({
    where: { pincode },
  });
  if (
    cachedRow &&
    Date.now() - cachedRow.checkedAt.getTime() < thirtyDaysMs
  ) {
    return {
      valid: cachedRow.valid,
      configured: true,
      pincode,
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
    const message =
      city || state
        ? `Valid pincode (${[city, state].filter(Boolean).join(", ")})`
        : "Valid pincode";

    await prisma.pincodeCache
      .upsert({
        where: { pincode },
        update: { valid: true, city, state, message, checkedAt: new Date() },
        create: { pincode, valid: true, city, state, message },
      })
      .catch(() => {});

    return {
      valid: true,
      configured: true,
      pincode,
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
    await prisma.pincodeCache
      .upsert({
        where: { pincode },
        update: {
          valid: false,
          city: null,
          state: null,
          message: invalidMessage,
          checkedAt: new Date(),
        },
        create: {
          pincode,
          valid: false,
          city: null,
          state: null,
          message: invalidMessage,
        },
      })
      .catch(() => {});
  }

  return {
    valid: false,
    configured: true,
    pincode,
    message: invalidMessage,
  };
}
