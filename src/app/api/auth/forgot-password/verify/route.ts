import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { getClientIpFromRequest } from "@/lib/ip";
import { query, queryOne } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";

const verifySchema = z.object({
  email: z.string().trim().email("Enter a valid Manager email address.").max(254),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit verification code from your email."),
  newPassword: z
    .string()
    .min(6, "New password must be at least 6 characters.")
    .max(128, "New password must be at most 128 characters."),
});

const MAX_OTP_ATTEMPTS = 5;

export async function POST(request: Request) {
  try {
    const clientIp = getClientIpFromRequest(request);
    const ipLimit = checkRateLimit(
      `mgr-reset-verify:ip:${clientIp}`,
      10,
      15 * 60 * 1000
    );
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          error: `Too many verification attempts. Try again in ${ipLimit.retryAfterSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    const body = await parseJsonBody(request);
    if (body.errorResponse) return body.errorResponse;

    const parsed = verifySchema.safeParse(body.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Valid email, 6-digit code, and new password (min 6 chars) are required.",
        },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const manager = await queryOne<{
      id: string;
      role: string;
      isActive: boolean;
      resetOtpHash: string | null;
      resetOtpExpiresAt: Date | null;
      resetOtpAttempts: number;
    }>(
      `SELECT "id", "role", "isActive", "resetOtpHash", "resetOtpExpiresAt", "resetOtpAttempts"
       FROM "User" WHERE "email" = $1`,
      [email]
    );

    if (
      !manager ||
      manager.role !== "MANAGER" ||
      !manager.isActive ||
      !manager.resetOtpHash ||
      !manager.resetOtpExpiresAt ||
      manager.resetOtpExpiresAt.getTime() < Date.now() ||
      manager.resetOtpAttempts >= MAX_OTP_ATTEMPTS
    ) {
      return NextResponse.json(
        { error: "Invalid or expired verification code." },
        { status: 400 }
      );
    }

    const validOtp = await verifyPassword(
      parsed.data.otp.trim(),
      manager.resetOtpHash
    );
    if (!validOtp) {
      const nextAttempts = manager.resetOtpAttempts + 1;
      await query(
        nextAttempts >= MAX_OTP_ATTEMPTS
          ? `UPDATE "User"
             SET "resetOtpHash" = NULL, "resetOtpExpiresAt" = NULL, "resetOtpAttempts" = 0, "updatedAt" = NOW()
             WHERE "id" = $1`
          : `UPDATE "User" SET "resetOtpAttempts" = $2, "updatedAt" = NOW() WHERE "id" = $1`,
        nextAttempts >= MAX_OTP_ATTEMPTS ? [manager.id] : [manager.id, nextAttempts]
      );
      return NextResponse.json(
        { error: "Invalid or expired verification code." },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.newPassword);
    await query(
      `UPDATE "User"
       SET "passwordHash" = $1,
           "resetOtpHash" = NULL,
           "resetOtpExpiresAt" = NULL,
           "resetOtpAttempts" = 0,
           "tokenVersion" = "tokenVersion" + 1,
           "updatedAt" = NOW()
       WHERE "id" = $2`,
      [passwordHash, manager.id]
    );

    return NextResponse.json({
      message: "Password updated. You can now sign in with your new password.",
    });
  } catch (error) {
    console.error("Manager forgot-password verify error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
