import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, requireSession } from "@/lib/auth";
import {
  ACTIVE_ASSIGNED_LEAD_WHERE,
  distributeUnassignedLeads,
} from "@/lib/distribution";
import { isPrivateOrLoopbackIp, normalizeIp } from "@/lib/ip";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  const rows = await prisma.user.findMany({
    where: { role: "AGENT" },
    orderBy: [{ isActive: "desc" }, { createdAt: "asc" }],
    select: {
      id: true,
      name: true,
      email: true,
      registeredIp: true,
      lastLoginIp: true,
      approvalStatus: true,
      role: true,
      isActive: true,
      leadsAllowed: true,
      dailyTargetAmount: true,
      pendingPasswordHash: true,
      passwordResetRequestedAt: true,
      createdAt: true,
      _count: {
        select: {
          assignedLeads: {
            where: ACTIVE_ASSIGNED_LEAD_WHERE,
          },
          submittedOrders: true,
        },
      },
    },
  });

  const agents = rows.map(({ pendingPasswordHash, ...rest }) => ({
    ...rest,
    hasPendingPasswordReset: Boolean(pendingPasswordHash),
  }));

  return NextResponse.json({ agents });
}

const createAgentSchema = z.object({
  name: z.string().trim().optional(),
  registeredIp: z.string().trim().min(1, "IP address is required."),
  password: z.string().min(6, "Password must be at least 6 characters."),
  leadsAllowed: z.number().int().min(0).nullable().optional(),
  dailyTargetAmount: z.number().min(0).optional(),
});

export async function POST(request: Request) {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  const json = await request.json();
  const parsed = createAgentSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Valid IP address and password (min 6 chars) are required.",
      },
      { status: 400 }
    );
  }

  const registeredIp = normalizeIp(parsed.data.registeredIp);
  if (!isPrivateOrLoopbackIp(registeredIp)) {
    return NextResponse.json(
      {
        error:
          "Enter a valid private IPv4 address (192.168.x.x, 10.x.x.x, 172.16-31.x.x, or 127.0.0.1).",
      },
      { status: 400 }
    );
  }

  const existing = await prisma.user.findUnique({ where: { registeredIp } });
  if (existing) {
    return NextResponse.json(
      { error: `An agent with IP ${registeredIp} already exists.` },
      { status: 409 }
    );
  }

  const name = parsed.data.name?.trim() || `Agent (${registeredIp})`;
  const passwordHash = await hashPassword(parsed.data.password);
  const { agent, assignedUnassignedCount } = await prisma.$transaction(
    async (tx) => {
      const created = await tx.user.create({
        data: {
          name,
          email: null,
          registeredIp,
          passwordHash,
          role: "AGENT",
          approvalStatus: "APPROVED",
          isActive: true,
          leadsAllowed: parsed.data.leadsAllowed ?? null,
          dailyTargetAmount: parsed.data.dailyTargetAmount ?? 5000,
        },
        select: {
          id: true,
          name: true,
          email: true,
          registeredIp: true,
          role: true,
          isActive: true,
          leadsAllowed: true,
          dailyTargetAmount: true,
          createdAt: true,
        },
      });

      const { assignedCount } = await distributeUnassignedLeads(tx);
      return { agent: created, assignedUnassignedCount: assignedCount };
    }
  );

  return NextResponse.json(
    { agent, assignedUnassignedCount },
    { status: 201 }
  );
}
