import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, verifyPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const verifySchema = z.object({
  email: z.string().trim().email("Enter a valid Manager email address."),
  otp: z
    .string()
    .trim()
    .regex(/^\d{6}$/, "Enter the 6-digit verification code from your email."),
  newPassword: z
    .string()
    .min(6, "New password must be at least 6 characters."),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const parsed = verifySchema.safeParse(json);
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
    const manager = await prisma.user.findUnique({
      where: { email },
      select: {
        id: true,
        role: true,
        resetOtpHash: true,
        resetOtpExpiresAt: true,
      },
    });

    if (
      !manager ||
      manager.role !== "MANAGER" ||
      !manager.resetOtpHash ||
      !manager.resetOtpExpiresAt ||
      manager.resetOtpExpiresAt.getTime() < Date.now()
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
      return NextResponse.json(
        { error: "Invalid or expired verification code." },
        { status: 400 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.newPassword);
    await prisma.user.update({
      where: { id: manager.id },
      data: {
        passwordHash,
        resetOtpHash: null,
        resetOtpExpiresAt: null,
      },
    });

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
