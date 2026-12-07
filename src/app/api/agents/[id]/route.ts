import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

const patchAgentSchema = z.object({
  isActive: z.boolean().optional(),
  name: z.string().min(2).optional(),
  approvalStatus: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
  leadsAllowed: z.number().int().min(0).nullable().optional(),
  dailyTargetAmount: z.number().min(0).optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const json = await request.json();
  const parsed = patchAgentSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const existing = await prisma.user.findUnique({ where: { id } });
  if (!existing || existing.role !== "AGENT") {
    return NextResponse.json({ error: "Agent not found" }, { status: 404 });
  }

  const nextData: Record<string, unknown> = {};
  if (parsed.data.name) {
    nextData.name = parsed.data.name.trim();
  }
  if (parsed.data.approvalStatus) {
    nextData.approvalStatus = parsed.data.approvalStatus;
    if (parsed.data.approvalStatus === "APPROVED" && parsed.data.isActive === undefined) {
      nextData.isActive = true;
    }
    if (parsed.data.approvalStatus === "REJECTED") {
      nextData.isActive = false;
    }
  }
  if (parsed.data.isActive !== undefined) {
    nextData.isActive = parsed.data.isActive;
  }
  if (parsed.data.leadsAllowed !== undefined) {
    nextData.leadsAllowed = parsed.data.leadsAllowed;
  }
  if (parsed.data.dailyTargetAmount !== undefined) {
    nextData.dailyTargetAmount = parsed.data.dailyTargetAmount;
  }

  const agent = await prisma.user.update({
    where: { id },
    data: nextData,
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
    },
  });

  return NextResponse.json({ agent });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const existing = await prisma.user.findUnique({
    where: { id },
    include: {
      _count: { select: { assignedLeads: true, submittedOrders: true } },
    },
  });

  if (!existing || existing.role !== "AGENT") {
    return NextResponse.json({ error: "Agent not found" }, { status: 404 });
  }

  if (existing._count.assignedLeads > 0 || existing._count.submittedOrders > 0) {
    return NextResponse.json(
      {
        error:
          "Cannot delete an agent who already has assigned leads or submitted orders. Pause or Decline instead.",
      },
      { status: 400 }
    );
  }

  await prisma.user.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
