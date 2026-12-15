import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { emitRealtimeEvent } from "@/lib/events";
import { getClientIpFromRequest } from "@/lib/ip";
import { generateId, query, queryOne } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";

const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters.")
    .max(100, "Full name must be at most 100 characters."),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters.")
    .max(128, "Password must be at most 128 characters."),
});

export async function POST(request: Request) {
  try {
    const clientIp = getClientIpFromRequest(request);
    const limit = checkRateLimit(`register:ip:${clientIp}`, 5, 15 * 60 * 1000);
    if (!limit.allowed) {
      return NextResponse.json(
        {
          error: `Too many registration requests. Try again in ${limit.retryAfterSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    const body = await parseJsonBody(request);
    if (body.errorResponse) return body.errorResponse;

    const parsed = registerSchema.safeParse(body.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Name (min 2 chars) and password (min 6 chars) are required.",
        },
        { status: 400 }
      );
    }

    const existing = await queryOne<{
      id: string;
      name: string;
      approvalStatus: string;
    }>(
      `SELECT "id", "name", "approvalStatus"
       FROM "User"
       WHERE LOWER("name") = LOWER($1)
         AND "approvalStatus" IN ('APPROVED', 'PENDING')`,
      [parsed.data.name]
    );

    if (existing) {
      return NextResponse.json(
        {
          error:
            existing.approvalStatus === "PENDING"
              ? `An agent account (${existing.name}) is already waiting for Manager approval.`
              : `An agent account (${existing.name}) already exists. Sign in with your name and password.`,
        },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);

    const user = await queryOne<{
      id: string;
      name: string;
      registeredIp: string | null;
      approvalStatus: string;
    }>(
      `INSERT INTO "User" (
         "id", "name", "email", "registeredIp", "lastLoginIp", "passwordHash",
         "role", "approvalStatus", "isActive", "createdAt", "updatedAt"
       ) VALUES ($1, $2, NULL, NULL, $3, $4, 'AGENT', 'PENDING', false, NOW(), NOW())
       RETURNING "id", "name", "registeredIp", "approvalStatus"`,
      [generateId(), parsed.data.name, clientIp, passwordHash]
    );

    emitRealtimeEvent("agents", "registered");
    return NextResponse.json(
      {
        user,
        message: `Account created for ${parsed.data.name}. Pending Manager approval before you can sign in and receive Round-Robin leads.`,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error("Agent IP register error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
