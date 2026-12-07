import { NextResponse } from "next/server";
import { z } from "zod";
import { signSessionToken, verifyPassword } from "@/lib/auth";
import { SESSION_COOKIE_NAME, UserRole } from "@/lib/constants";
import { getClientIpFromRequest, normalizeIp } from "@/lib/ip";
import { prisma } from "@/lib/prisma";

const loginSchema = z
  .object({
    identifier: z.string().trim().min(1).optional(),
    email: z.string().trim().min(1).optional(),
    password: z.string().min(1),
  })
  .refine((v) => Boolean(v.identifier || v.email), {
    message: "Email or IP address is required.",
  });

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const parsed = loginSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Email or IP address and password are required." },
        { status: 400 }
      );
    }

    const rawIdentifier = (parsed.data.identifier ?? parsed.data.email ?? "").trim();
    const clientIp = getClientIpFromRequest(request);

    const user = rawIdentifier.includes("@")
      ? await prisma.user.findUnique({
          where: { email: rawIdentifier.toLowerCase() },
        })
      : await prisma.user.findUnique({
          where: { registeredIp: normalizeIp(rawIdentifier) },
        });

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

    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginIp: clientIp },
    });

    const token = await signSessionToken({
      userId: user.id,
      role: user.role as UserRole,
      email: user.email,
      registeredIp: user.registeredIp,
      name: user.name,
    });

    const response = NextResponse.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        registeredIp: user.registeredIp,
        role: user.role,
        isActive: user.isActive,
      },
    });

    const isHttps =
      request.url.startsWith("https://") ||
      request.headers.get("x-forwarded-proto") === "https";

    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttps,
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (error) {
    console.error("Login error:", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
