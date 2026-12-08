import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { assignLeadRoundRobin } from "@/lib/distribution";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");
  const search = searchParams.get("search")?.trim();
  const agentIdParam = searchParams.get("agentId");
  const hasOrderParam = searchParams.get("hasOrder");
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10) || 1);
  const pageSize = Math.min(
    200,
    Math.max(1, parseInt(searchParams.get("pageSize") || "50", 10) || 50)
  );

  const where: Record<string, unknown> = {};

  if (auth.user.role === "AGENT") {
    where.assignedAgentId = auth.user.userId;
  } else if (agentIdParam === "UNASSIGNED") {
    where.assignedAgentId = null;
  } else if (agentIdParam) {
    where.assignedAgentId = agentIdParam;
  }

  if (status && status !== "ALL") {
    where.status = status;
  }

  if (hasOrderParam === "false") {
    where.order = { is: null };
  }

  if (search) {
    where.OR = [
      { name: { contains: search } },
      { phone: { contains: search } },
      { email: { contains: search } },
      { campaignName: { contains: search } },
      { city: { contains: search } },
    ];
  }

  const [leads, total] = await Promise.all([
    prisma.lead.findMany({
      where,
      orderBy: { receivedAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        assignedAgent: {
          select: { id: true, name: true, email: true },
        },
        order: {
          select: {
            id: true,
            status: true,
            productName: true,
            quantity: true,
            totalAmount: true,
            trackingNumber: true,
          },
        },
        _count: {
          select: { callLogs: true },
        },
      },
    }),
    prisma.lead.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  return NextResponse.json({ leads, total, page, pageSize, totalPages });
}

const createLeadSchema = z.object({
  name: z.string().min(1),
  phone: z.string().min(3),
  email: z.string().email().optional().or(z.literal("")),
  campaignName: z.string().optional(),
  formName: z.string().optional(),
  city: z.string().optional(),
  notes: z.string().optional(),
});

export async function POST(request: Request) {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  const json = await request.json();
  const parsed = createLeadSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Lead name and phone are required." },
      { status: 400 }
    );
  }

  const created = await prisma.$transaction(async (tx) => {
    const lead = await tx.lead.create({
      data: {
        source: "MANUAL",
        name: parsed.data.name.trim(),
        phone: parsed.data.phone.trim(),
        email: parsed.data.email ? parsed.data.email.trim() : null,
        campaignName: parsed.data.campaignName?.trim() || null,
        formName: parsed.data.formName?.trim() || null,
        city: parsed.data.city?.trim() || null,
        notes: parsed.data.notes?.trim() || null,
        status: "NEW",
      },
    });

    await assignLeadRoundRobin(tx, lead.id);

    return tx.lead.findUnique({
      where: { id: lead.id },
      include: {
        assignedAgent: { select: { id: true, name: true, email: true } },
      },
    });
  });

  return NextResponse.json({ lead: created }, { status: 201 });
}
