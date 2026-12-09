import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { getClientIpFromRequest } from "@/lib/ip";
import {
  resolveSmtpConfig,
  sendManagerPasswordResetOtpEmail,
} from "@/lib/mailer";
import { query, queryOne } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";

const requestSchema = z.object({
  email: z.string().trim().email("Enter a valid Manager email address.").max(254),
});

const OTP_EXPIRY_MINUTES = 15;

export async function POST(request: Request) {
  try {
    const clientIp = getClientIpFromRequest(request);
    const ipLimit = checkRateLimit(
      `mgr-reset-req:ip:${clientIp}`,
      5,
      15 * 60 * 1000
    );
    if (!ipLimit.allowed) {
      return NextResponse.json(
        {
          error: `Too many reset requests. Try again in ${ipLimit.retryAfterSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    const body = await parseJsonBody(request);
    if (body.errorResponse) return body.errorResponse;

    const parsed = requestSchema.safeParse(body.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Valid Manager email address is required.",
        },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const emailLimit = checkRateLimit(
      `mgr-reset-req:email:${email}`,
      3,
      15 * 60 * 1000
    );
    if (!emailLimit.allowed) {
      return NextResponse.json(
        {
          error: `Too many reset requests for this email. Try again in ${emailLimit.retryAfterSeconds} seconds.`,
        },
        { status: 429 }
      );
    }

    const smtp = await resolveSmtpConfig();
    if (!smtp) {
      return NextResponse.json(
        {
          error:
            "Password reset email delivery is currently unavailable. Contact your administrator.",
        },
        { status: 503 }
      );
    }

    const manager = await queryOne<{
      id: string;
      name: string;
      email: string | null;
      role: string;
      isActive: boolean;
    }>(
      `SELECT "id", "name", "email", "role", "isActive" FROM "User" WHERE "email" = $1`,
      [email]
    );

    if (manager && manager.role === "MANAGER" && manager.isActive && manager.email) {
      const otp = crypto.randomInt(100000, 1000000).toString();
      const resetOtpHash = await hashPassword(otp);
      const resetOtpExpiresAt = new Date(
        Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000
      );

      await query(
        `UPDATE "User"
         SET "resetOtpHash" = $1, "resetOtpExpiresAt" = $2, "resetOtpAttempts" = 0, "updatedAt" = NOW()
         WHERE "id" = $3`,
        [resetOtpHash, resetOtpExpiresAt, manager.id]
      );

      await sendManagerPasswordResetOtpEmail({
        toEmail: manager.email,
        managerName: manager.name,
        otp,
        expiresMinutes: OTP_EXPIRY_MINUTES,
      });
    }

    return NextResponse.json({
      message:
        "If a Manager account exists for that email, a 6-digit verification code has been sent.",
    });
  } catch (error) {
    console.error("Manager forgot-password request error:", error);
    return NextResponse.json(
      { error: "Unable to send verification code right now." },
      { status: 500 }
    );
  }
}
