import { NextResponse } from "next/server";
import { z } from "zod";
import { signSessionToken, verifyPassword } from "@/lib/auth";
import { SESSION_COOKIE_NAME, UserRole } from "@/lib/constants";
import { distributeUnassignedLeads } from "@/lib/distribution";
import { parseJsonBody } from "@/lib/http";
import {
  getClientIpFromRequest,
  isHttpsRequest,
  normalizeIp,
} from "@/lib/ip";
import { queryOne, withTransaction } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";

const loginSchema = z
  .object({
    identifier: z.string().trim().min(1).max(254).optional(),
    email: z.string().trim().min(1).max(254).optional(),
    password: z.string().min(1).max(128),
    rememberMe: z.boolean().optional(),
  })
  .refine((v) => Boolean(v.identifier || v.email), {
    message: "Email or IP address is required.",
  });

export async function POST(request: Request) {
  try {
    const clientIp = getClientIpFromRequest(request);
    const ipLimit = checkRateLimit(`login:ip:${clientIp}`, 20, 15 * 60 * 1000);
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          error: `Too many sign-in attempts. Try again in ${ipLimit.retryAfterSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    const body = await parseJsonBody(request);
    if (body.errorResponse) return body.errorResponse;

    const parsed = loginSchema.safeParse(body.data);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Email or IP address and password are required." },
        { status: 400 }
      );
    }

    const rawIdentifier = (
      parsed.data.identifier ??
      parsed.data.email ??
      ""
    ).trim();

    const identKey = rawIdentifier.toLowerCase();
    const idLimit = checkRateLimit(
      `login:id:${identKey}`,
      10,
      15 * 60 * 1000
    );
    if (!idLimit.allowed) {
      return NextResponse.json(
        {
          error: `Too many failed sign-in attempts for this account. Try again in ${idLimit.retryAfterSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    const user = rawIdentifier.includes("@")
      ? await queryOne<{
          id: string;
          name: string;
          email: string | null;
          registeredIp: string | null;
          passwordHash: string;
          role: string;
          approvalStatus: string;
          isActive: boolean;
          pausedByManager: boolean;
          tokenVersion: number;
        }>(
          `SELECT "id", "name", "email", "registeredIp", "passwordHash", "role", "approvalStatus", "isActive", "pausedByManager", "tokenVersion"
           FROM "User" WHERE "email" = $1`,
          [rawIdentifier.toLowerCase()]
        )
      : await queryOne<{
          id: string;
          name: string;
          email: string | null;
          registeredIp: string | null;
          passwordHash: string;
          role: string;
          approvalStatus: string;
          isActive: boolean;
          pausedByManager: boolean;
          tokenVersion: number;
        }>(
          `SELECT "id", "name", "email", "registeredIp", "passwordHash", "role", "approvalStatus", "isActive", "pausedByManager", "tokenVersion"
           FROM "User"
           WHERE "registeredIp" = $1
           ORDER BY CASE WHEN "approvalStatus" = 'APPROVED' THEN 0 WHEN "approvalStatus" = 'PENDING' THEN 1 ELSE 2 END
           LIMIT 1`,
          [normalizeIp(rawIdentifier)]
        );

    if (!user) {
      return NextResponse.json(
        { error: "Invalid email/IP address or password." },
        { status: 401 }
      );
    }

    const valid = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!valid) {
      return NextResponse.json(
        { error: "Invalid email/IP address or password." },
        { status: 401 }
      );
    }

    if (user.approvalStatus === "PENDING") {
      return NextResponse.json(
        {
          error:
            "Your account is pending Manager approval. Ask your Manager to approve your IP in Gmail & Agents settings.",
        },
        { status: 403 }
      );
    }

    if (user.approvalStatus === "REJECTED") {
      return NextResponse.json(
        { error: "Your agent registration was declined by a Manager." },
        { status: 403 }
      );
    }

    if (user.approvalStatus === "LEFT") {
      return NextResponse.json(
        {
          error:
            "This agent account has been marked as Left and can no longer sign in.",
        },
        { status: 403 }
      );
    }

    const now = new Date();
    const shouldActivateAgent =
      user.role === "AGENT" && !user.pausedByManager;

    const updatedUser = await withTransaction(async (tx) => {
      const updatedRes = await tx.query<{
        id: string;
        name: string;
        email: string | null;
        registeredIp: string | null;
        role: string;
        isActive: boolean;
        pausedByManager: boolean;
      }>(
        user.role === "AGENT"
          ? `UPDATE "User"
             SET "lastLoginIp" = $1, "lastSeenAt" = $2, "isActive" = $3, "updatedAt" = $2
             WHERE "id" = $4
             RETURNING "id", "name", "email", "registeredIp", "role", "isActive", "pausedByManager"`
          : `UPDATE "User"
             SET "lastLoginIp" = $1, "updatedAt" = $2
             WHERE "id" = $3
             RETURNING "id", "name", "email", "registeredIp", "role", "isActive", "pausedByManager"`,
        user.role === "AGENT"
          ? [clientIp, now, shouldActivateAgent, user.id]
          : [clientIp, now, user.id]
      );

      if (shouldActivateAgent && !user.isActive) {
        await distributeUnassignedLeads(tx);
      }

      return updatedRes.rows[0];
    });

    const rememberMe = Boolean(parsed.data.rememberMe);
    const token = await signSessionToken(
      {
        userId: user.id,
        role: user.role as UserRole,
        email: user.email,
        registeredIp: user.registeredIp,
        name: user.name,
        tokenVersion: user.tokenVersion,
      },
      rememberMe ? "30d" : "1d"
    );

    const response = NextResponse.json({
      user: updatedUser,
    });

    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "strict",
      secure: isHttpsRequest(request),
      path: "/",
      ...(rememberMe ? { maxAge: 60 * 60 * 24 * 30 } : {}),
    });

    return response;
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
