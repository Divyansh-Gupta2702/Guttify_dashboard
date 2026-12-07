import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { SESSION_COOKIE_NAME, UserRole } from "./constants";
import { prisma } from "./prisma";

export interface SessionPayload {
  userId: string;
  role: UserRole;
  email: string | null;
  registeredIp: string | null;
  name: string;
}

function getAuthSecret(): Uint8Array {
  const secret =
    process.env.AUTH_SECRET || "dev-meta-leads-crm-secret-change-in-production-32chars";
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

export async function signSessionToken(payload: SessionPayload): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("7d")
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
      typeof payload.name !== "string"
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

  const user = await prisma.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      role: true,
      email: true,
      registeredIp: true,
      name: true,
      approvalStatus: true,
    },
  });
  if (!user || user.approvalStatus !== "APPROVED") return null;

  return {
    userId: user.id,
    role: user.role as UserRole,
    email: user.email,
    registeredIp: user.registeredIp,
    name: user.name,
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
