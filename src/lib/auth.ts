import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, UserRole } from "./constants";
import { queryOne } from "./db";

export interface SessionPayload {
  userId: string;
  role: UserRole;
  email: string | null;
  registeredIp: string | null;
  name: string;
  isActive?: boolean;
  pausedByManager?: boolean;
  tokenVersion: number;
}

const KNOWN_WEAK_SECRETS = new Set([
  "change-this-to-a-long-random-secret",
  "dev-lifechart-dashboard-secret-change-in-production-32chars",
  "replace-with-a-long-random-secret",
]);

export function isAuthSecretWeak(secret: string | undefined): boolean {
  const trimmed = secret?.trim() || "";
  return trimmed.length < 32 || KNOWN_WEAK_SECRETS.has(trimmed);
}

function getAuthSecret(): Uint8Array {
  const configured = process.env.AUTH_SECRET?.trim();
  if (process.env.NODE_ENV === "production" && isAuthSecretWeak(configured)) {
    throw new Error(
      "AUTH_SECRET must be set to a unique random string of at least 32 characters in production."
    );
  }
  const secret =
    configured || "dev-lifechart-dashboard-secret-change-in-production-32chars";
  return new TextEncoder().encode(secret);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function signSessionToken(
  payload: SessionPayload,
  expiresIn: string = "7d"
): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresIn)
    .sign(getAuthSecret());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getAuthSecret());
    if (
      typeof payload.userId !== "string" ||
      typeof payload.role !== "string" ||
      typeof payload.name !== "string" ||
      typeof payload.tokenVersion !== "number"
    ) {
      return null;
    }
    return {
      userId: payload.userId,
      role: payload.role as UserRole,
      email: typeof payload.email === "string" ? payload.email : null,
      registeredIp:
        typeof payload.registeredIp === "string" ? payload.registeredIp : null,
      name: payload.name,
      tokenVersion: payload.tokenVersion,
    };
  } catch {
    return null;
  }
}

export async function getSessionUser(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const session = await verifySessionToken(token);
  if (!session) return null;

  const user = await queryOne<{
    id: string;
    role: string;
    email: string | null;
    registeredIp: string | null;
    name: string;
    approvalStatus: string;
    isActive: boolean;
    pausedByManager: boolean;
    tokenVersion: number;
  }>(
    `SELECT "id", "role", "email", "registeredIp", "name", "approvalStatus", "isActive", "pausedByManager", "tokenVersion"
     FROM "User"
     WHERE "id" = $1`,
    [session.userId]
  );
  if (
    !user ||
    user.approvalStatus !== "APPROVED" ||
    user.tokenVersion !== session.tokenVersion
  ) {
    return null;
  }

  return {
    userId: user.id,
    role: user.role as UserRole,
    email: user.email,
    registeredIp: user.registeredIp,
    name: user.name,
    isActive: user.isActive,
    pausedByManager: user.pausedByManager,
    tokenVersion: user.tokenVersion,
  };
}

export async function requireSession(allowedRoles?: UserRole[]): Promise<
  | { user: SessionPayload; errorResponse?: never }
  | { user?: never; errorResponse: NextResponse }
> {
  const user = await getSessionUser();
  if (!user) {
    return {
      errorResponse: NextResponse.json(
        { error: "Authentication required" },
        { status: 401 }
      ),
    };
  }
  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return {
      errorResponse: NextResponse.json(
        { error: "Forbidden: insufficient permissions" },
        { status: 403 }
      ),
    };
  }
  return { user };
}
