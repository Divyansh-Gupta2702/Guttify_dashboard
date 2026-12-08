import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword } from "@/lib/auth";
import { getClientIpFromRequest, isPrivateOrLoopbackIp } from "@/lib/ip";
import { prisma } from "@/lib/prisma";

const agentResetSchema = z.object({
  newPassword: z
    .string()
    .min(6, "New password must be at least 6 characters."),
});

export async function POST(request: Request) {
  try {
    const json = await request.json();
    const parsed = agentResetSchema.safeParse(json);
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

    const clientIp = getClientIpFromRequest(request);
    if (!isPrivateOrLoopbackIp(clientIp)) {
      return NextResponse.json(
        {
          error: `Public IP (${clientIp}) is not allowed. Agents must connect over the private network.`,
        },
        { status: 403 }
      );
    }

    const agent = await prisma.user.findUnique({
      where: { registeredIp: clientIp },
      select: {
        id: true,
        name: true,
        role: true,
        approvalStatus: true,
      },
    });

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
          error:
            "Your account is still pending initial Manager approval.",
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

    const pendingPasswordHash = await hashPassword(parsed.data.newPassword);
    await prisma.user.update({
      where: { id: agent.id },
      data: {
        pendingPasswordHash,
        passwordResetRequestedAt: new Date(),
      },
    });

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
