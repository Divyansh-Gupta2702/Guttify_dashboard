import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { getClientIpFromRequest, isPrivateOrLoopbackIp } from "@/lib/ip";
import { query, queryOne } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";

const agentResetSchema = z.object({
  newPassword: z
    .string()
    .min(6, "New password must be at least 6 characters.")
    .max(128, "New password must be at most 128 characters."),
});

export async function POST(request: Request) {
  try {
    const clientIp = getClientIpFromRequest(request);
    const limit = checkRateLimit(
      `agent-reset:ip:${clientIp}`,
      5,
      15 * 60 * 1000
    );
    if (!limit.allowed) {
      return NextResponse.json(
        {
          error: `Too many password reset requests. Try again in ${limit.retryAfterSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    const body = await parseJsonBody(request);
    if (body.errorResponse) return body.errorResponse;

    const parsed = agentResetSchema.safeParse(body.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "New password (min 6 chars) is required.",
        },
        { status: 400 }
      );
    }

    if (!isPrivateOrLoopbackIp(clientIp)) {
      return NextResponse.json(
        {
          error: `Public IP (${clientIp}) is not allowed. Agents must connect over the private network.`,
        },
        { status: 403 }
      );
    }

    const agent = await queryOne<{
      id: string;
      name: string;
      role: string;
      approvalStatus: string;
    }>(
      `SELECT "id", "name", "role", "approvalStatus" FROM "User" WHERE "registeredIp" = $1`,
      [clientIp]
    );

    if (!agent || agent.role !== "AGENT") {
      return NextResponse.json(
        {
          error: `No agent account found for IP ${clientIp}. Use Agent Sign Up (IP) to create one.`,
        },
        { status: 404 }
      );
    }

    if (agent.approvalStatus === "PENDING") {
      return NextResponse.json(
        {
          error: "Your account is still pending initial Manager approval.",
        },
        { status: 403 }
      );
    }

    if (agent.approvalStatus === "REJECTED") {
      return NextResponse.json(
        { error: "Your agent registration was declined by a Manager." },
        { status: 403 }
      );
    }

    if (agent.approvalStatus === "LEFT") {
      return NextResponse.json(
        {
          error:
            "This agent account has been marked as Left and can no longer sign in.",
        },
        { status: 403 }
      );
    }

    const pendingPasswordHash = await hashPassword(parsed.data.newPassword);
    await query(
      `UPDATE "User"
       SET "pendingPasswordHash" = $1, "passwordResetRequestedAt" = NOW(), "updatedAt" = NOW()
       WHERE "id" = $2`,
      [pendingPasswordHash, agent.id]
    );

    return NextResponse.json({
      message: `Password reset request submitted for ${agent.name} (${clientIp}). Ask your Manager to approve it in Settings.`,
    });
  } catch (error) {
    console.error("Agent forgot-password error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
