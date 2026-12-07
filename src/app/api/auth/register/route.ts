import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/lib/auth";
import { getClientIpFromRequest, isPrivateOrLoopbackIp } from "@/lib/ip";
import { prisma } from "@/lib/prisma";

const registerSchema = z.object({
  name: z.string().trim().min(2, "Full name must be at least 2 characters."),
  password: z.string().min(6, "Password must be at least 6 characters."),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const parsed = registerSchema.safeParse(json);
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

    const clientIp = getClientIpFromRequest(request);

    if (!isPrivateOrLoopbackIp(clientIp)) {
      return NextResponse.json(
        {
          error: `Public IP (${clientIp}) is not allowed. Agents must connect over the private network (192.168.x.x, 10.x.x.x, or 172.16-31.x.x).`,
        },
        { status: 403 }
      );
    }

    const existing = await prisma.user.findUnique({
      where: { registeredIp: clientIp },
      select: { id: true, name: true, approvalStatus: true },
    });

    if (existing) {
      return NextResponse.json(
        {
          error:
            existing.approvalStatus === "PENDING"
              ? `An agent account (${existing.name}) for IP ${clientIp} is already waiting for Manager approval.`
              : `An agent account (${existing.name}) already exists for IP ${clientIp}. Sign in with your IP address and password.`,
        },
        { status: 409 }
      );
    }

    const passwordHash = await hashPassword(parsed.data.password);

    const user = await prisma.user.create({
      data: {
        name: parsed.data.name,
        email: null,
        registeredIp: clientIp,
        lastLoginIp: clientIp,
        passwordHash,
        role: "AGENT",
        approvalStatus: "PENDING",
        isActive: false,
      },
      select: {
        id: true,
        name: true,
        registeredIp: true,
        approvalStatus: true,
      },
    });

    return NextResponse.json(
      {
        user,
        message: `Account created for IP ${clientIp}. Pending Manager approval before you can sign in and receive Round-Robin leads.`,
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
