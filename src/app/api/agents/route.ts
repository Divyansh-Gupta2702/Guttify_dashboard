import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, requireSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  const agents = await prisma.user.findMany({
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
      createdAt: true,
      _count: {
        select: {
          assignedLeads: true,
          submittedOrders: true,
        },
      },
    },
  });

  return NextResponse.json({ agents });
}

const createAgentSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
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
      { error: "Name, valid email, and password (min 6 chars) are required." },
      { status: 400 }
    );
  }

  const email = parsed.data.email.trim().toLowerCase();
  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    return NextResponse.json(
      { error: "A user with this email already exists." },
      { status: 409 }
    );
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const agent = await prisma.user.create({
    data: {
      name: parsed.data.name.trim(),
      email,
      passwordHash,
      role: "AGENT",
      isActive: true,
      leadsAllowed: parsed.data.leadsAllowed ?? null,
      dailyTargetAmount: parsed.data.dailyTargetAmount ?? 5000,
    },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      leadsAllowed: true,
      dailyTargetAmount: true,
      createdAt: true,
    },
  });

  return NextResponse.json({ agent }, { status: 201 });
}
