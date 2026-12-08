import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { handleOrderDispatched } from "@/lib/distribution";
import { prisma } from "@/lib/prisma";

const orderActionSchema = z.object({
  action: z.enum(["CONFIRM", "DISPATCH", "CANCEL"]),
  courierName: z.string().optional(),
  trackingNumber: z.string().optional(),
  managerNotes: z.string().optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const existing = await prisma.order.findUnique({ where: { id } });
  if (!existing) {
    return NextResponse.json({ error: "Order not found" }, { status: 404 });
  }

  const json = await request.json();
  const parsed = orderActionSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid order action" }, { status: 400 });
  }

  const { action, courierName, trackingNumber, managerNotes } = parsed.data;
  const now = new Date();

  if (action === "CONFIRM") {
    if (existing.status === "DISPATCHED" || existing.status === "CANCELLED") {
      return NextResponse.json(
        { error: `Cannot confirm an order in ${existing.status} state.` },
        { status: 400 }
      );
    }
    const order = await prisma.order.update({
      where: { id },
      data: {
        status: "CONFIRMED",
        managerId: auth.user.userId,
        confirmedAt: now,
        managerNotes: managerNotes?.trim() || existing.managerNotes,
      },
      include: {
        lead: true,
        agent: { select: { id: true, name: true } },
        manager: { select: { id: true, name: true } },
        items: true,
      },
    });
    return NextResponse.json({ order });
  }

  if (action === "DISPATCH") {
    if (existing.status === "CANCELLED") {
      return NextResponse.json(
        { error: "Cannot dispatch a cancelled order." },
        { status: 400 }
      );
    }
    if (!courierName?.trim() || !trackingNumber?.trim()) {
      return NextResponse.json(
        { error: "Courier name and tracking number are required to dispatch." },
        { status: 400 }
      );
    }

    const { order, assignedUnassignedCount } = await prisma.$transaction(
      async (tx) => {
        const updated = await tx.order.update({
          where: { id },
          data: {
            status: "DISPATCHED",
            managerId: auth.user.userId,
            confirmedAt: existing.confirmedAt ?? now,
            dispatchedAt: now,
            courierName: courierName.trim(),
            trackingNumber: trackingNumber.trim(),
            managerNotes: managerNotes?.trim() || existing.managerNotes,
          },
          include: {
            lead: true,
            agent: { select: { id: true, name: true } },
            manager: { select: { id: true, name: true } },
            items: true,
          },
        });

        const { assignedCount } = await handleOrderDispatched(tx);
        return { order: updated, assignedUnassignedCount: assignedCount };
      }
    );
    return NextResponse.json({ order, assignedUnassignedCount });
  }

  // CANCEL
  const order = await prisma.order.update({
    where: { id },
    data: {
      status: "CANCELLED",
      managerId: auth.user.userId,
      managerNotes: managerNotes?.trim() || existing.managerNotes,
    },
    include: {
      lead: true,
      agent: { select: { id: true, name: true } },
      manager: { select: { id: true, name: true } },
      items: true,
    },
  });
  return NextResponse.json({ order });
}
