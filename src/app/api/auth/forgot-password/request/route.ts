import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/lib/auth";
import {
  resolveSmtpConfig,
  sendManagerPasswordResetOtpEmail,
} from "@/lib/mailer";
import { prisma } from "@/lib/prisma";

const requestSchema = z.object({
  email: z.string().trim().email("Enter a valid Manager email address."),
});

const OTP_EXPIRY_MINUTES = 15;

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const parsed = requestSchema.safeParse(json);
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

    const smtp = await resolveSmtpConfig();
    if (!smtp) {
      return NextResponse.json(
        {
          error:
            "SMTP is not configured. Set SMTP_USER/SMTP_PASS or GMAIL_IMAP_EMAIL/GMAIL_IMAP_APP_PASSWORD in .env (or connect Gmail IMAP in Settings).",
        },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const manager = await prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, email: true, role: true },
    });

    if (manager && manager.role === "MANAGER" && manager.email) {
      const otp = crypto.randomInt(100000, 1000000).toString();
      const resetOtpHash = await hashPassword(otp);
      const resetOtpExpiresAt = new Date(
        Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000
      );

      await prisma.user.update({
        where: { id: manager.id },
        data: { resetOtpHash, resetOtpExpiresAt },
      });

      await sendManagerPasswordResetOtpEmail({
        toEmail: manager.email,
        managerName: manager.name,
        otp,
        expiresMinutes: OTP_EXPIRY_MINUTES,
      });
    }

    return NextResponse.json({
      message:
        "If a Manager account exists for that email, a 6-digit verification code has been sent via SMTP.",
    });
  } catch (error) {
    console.error("Manager forgot-password request error:", error);
    const detail =
      error instanceof Error ? error.message : "Failed to send reset email.";
    return NextResponse.json({ error: detail }, { status: 500 });
  }
}
