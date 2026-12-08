import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { LEAD_STATUSES } from "@/lib/constants";
import { distributeUnassignedLeads } from "@/lib/distribution";
import { prisma } from "@/lib/prisma";
import {
  isValidIndianPincodeFormat,
  validatePincodeWithShiprocket,
} from "@/lib/shiprocket";

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const lead = await prisma.lead.findUnique({
    where: { id },
    include: {
      assignedAgent: { select: { id: true, name: true, email: true } },
      callLogs: {
        orderBy: { calledAt: "desc" },
        include: { agent: { select: { id: true, name: true } } },
      },
      order: {
        include: {
          agent: { select: { id: true, name: true } },
          manager: { select: { id: true, name: true } },
          items: true,
        },
      },
    },
  });

  if (!lead) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  if (
    auth.user.role === "AGENT" &&
    lead.assignedAgentId !== auth.user.userId
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  return NextResponse.json({ lead });
}

const orderItemSchema = z.object({
  productId: z.string().optional(),
  productName: z.string().min(1),
  quantity: z.number().int().min(1).default(1),
  unitPrice: z.number().nonnegative(),
});

const patchLeadSchema = z.object({
  status: z.enum(LEAD_STATUSES).optional(),
  callNotes: z.string().max(1000).optional(),
  assignedAgentId: z.string().nullable().optional(),
  order: z
    .object({
      items: z.array(orderItemSchema).min(1).optional(),
      productName: z.string().min(1).optional(),
      quantity: z.number().int().min(1).optional(),
      totalAmount: z.number().positive().optional(),
      shippingAddress: z.string().min(2),
      shippingCity: z.string().optional(),
      shippingState: z.string().optional(),
      shippingPincode: z.string().optional(),
    })
    .refine(
      (val) => Boolean(val.items?.length || val.productName),
      "At least one product is required."
    )
    .optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const existing = await prisma.lead.findUnique({
    where: { id },
    include: { order: true },
  });

  if (!existing) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  if (
    auth.user.role === "AGENT" &&
    existing.assignedAgentId !== auth.user.userId
  ) {
    return NextResponse.json(
      { error: "You can only update leads assigned to you." },
      { status: 403 }
    );
  }

  const json = await request.json();
  const parsed = patchLeadSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid update payload", details: parsed.error.flatten() },
      { status: 400 }
    );
  }

  const { status, callNotes, assignedAgentId, order } = parsed.data;

  if (assignedAgentId !== undefined && auth.user.role !== "MANAGER") {
    return NextResponse.json(
      { error: "Only managers can reassign leads." },
      { status: 403 }
    );
  }

  if (status === "ORDER_SUBMITTED" && !existing.order && !order) {
    return NextResponse.json(
      {
        error:
          "Order details (at least one product, amount, and shipping address) are required.",
      },
      { status: 400 }
    );
  }

  if (order && existing.order) {
    if (existing.order.status === "DISPATCHED") {
      return NextResponse.json(
        { error: "Cannot edit an order that has already been dispatched." },
        { status: 400 }
      );
    }
    if (
      existing.order.status !== "CANCELLED" &&
      auth.user.role !== "AGENT"
    ) {
      return NextResponse.json(
        { error: "Only calling agents can edit submitted order details." },
        { status: 403 }
      );
    }
  }

  let validatedPincode: string | null = null;
  if (order) {
    const rawPin =
      order.shippingPincode?.trim() ||
      order.shippingAddress.match(/\b[1-9][0-9]{5}\b/)?.[0] ||
      "";
    if (rawPin) {
      if (!isValidIndianPincodeFormat(rawPin)) {
        return NextResponse.json(
          { error: "Delivery pincode must be a valid 6-digit Indian pincode." },
          { status: 400 }
        );
      }
      const check = await validatePincodeWithShiprocket(rawPin);
      if (check.configured && !check.valid) {
        return NextResponse.json(
          { error: check.message || "Invalid delivery pincode in Shiprocket." },
          { status: 400 }
        );
      }
      validatedPincode = rawPin;
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    const updateData: Record<string, unknown> = {};

    if (status) {
      updateData.status = status;
    }

    if (assignedAgentId !== undefined) {
      updateData.assignedAgentId = assignedAgentId;
      updateData.assignedAt = assignedAgentId ? new Date() : null;
      if (assignedAgentId && existing.status === "NEW" && !status) {
        updateData.status = "ASSIGNED";
      }
    }

    if (Object.keys(updateData).length > 0) {
      await tx.lead.update({
        where: { id },
        data: updateData,
      });
    }

    if (status || callNotes?.trim()) {
      await tx.callLog.create({
        data: {
          leadId: id,
          agentId: auth.user.userId,
          outcome: status ?? existing.status,
          notes: callNotes?.trim() || null,
        },
      });
    }

    if (order) {
      const normalizedItems =
        order.items && order.items.length > 0
          ? order.items.map((item) => ({
              productId: item.productId || null,
              productName: item.productName.trim(),
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              lineTotal: Number((item.quantity * item.unitPrice).toFixed(2)),
            }))
          : [
              {
                productId: null,
                productName: (order.productName ?? "Product").trim(),
                quantity: order.quantity ?? 1,
                unitPrice: Number(
                  (
                    (order.totalAmount ?? 0) / Math.max(1, order.quantity ?? 1)
                  ).toFixed(2)
                ),
                lineTotal: order.totalAmount ?? 0,
              },
            ];

      const totalQuantity = normalizedItems.reduce(
        (sum, item) => sum + item.quantity,
        0
      );
      const computedAmount = normalizedItems.reduce(
        (sum, item) => sum + item.lineTotal,
        0
      );
      const finalAmount =
        order.totalAmount && order.totalAmount > 0
          ? order.totalAmount
          : computedAmount;

      if (finalAmount <= 0) {
        throw new Error("Order total amount must be greater than 0.");
      }

      const summaryProductName = normalizedItems
        .map((item) =>
          item.quantity > 1
            ? `${item.productName} (×${item.quantity})`
            : item.productName
        )
        .join(" + ");

      const orderAgentId = existing.assignedAgentId ?? auth.user.userId;
      const isReorder = existing.order?.status === "CANCELLED";
      const savedOrder = await tx.order.upsert({
        where: { leadId: id },
        update: {
          productName: summaryProductName,
          quantity: totalQuantity,
          totalAmount: finalAmount,
          shippingAddress: order.shippingAddress.trim(),
          shippingCity: order.shippingCity?.trim() || null,
          shippingState: order.shippingState?.trim() || null,
          shippingPincode: validatedPincode,
          ...(isReorder
            ? {
                status: "PENDING_CONFIRMATION",
                agentId: orderAgentId,
                managerId: null,
                confirmedAt: null,
                dispatchedAt: null,
                courierName: null,
                trackingNumber: null,
                managerNotes: null,
                createdAt: new Date(),
              }
            : {}),
        },
        create: {
          leadId: id,
          agentId: orderAgentId,
          productName: summaryProductName,
          quantity: totalQuantity,
          totalAmount: finalAmount,
          shippingAddress: order.shippingAddress.trim(),
          shippingCity: order.shippingCity?.trim() || null,
          shippingState: order.shippingState?.trim() || null,
          shippingPincode: validatedPincode,
          status: "PENDING_CONFIRMATION",
        },
      });

      await tx.orderItem.deleteMany({ where: { orderId: savedOrder.id } });
      await tx.orderItem.createMany({
        data: normalizedItems.map((item) => ({
          orderId: savedOrder.id,
          productId: item.productId,
          productName: item.productName,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          lineTotal: item.lineTotal,
        })),
      });
    }

    if (status === "WRONG_NUMBER" && existing.status !== "WRONG_NUMBER") {
      await distributeUnassignedLeads(tx);
    }

    return tx.lead.findUnique({
      where: { id },
      include: {
        assignedAgent: { select: { id: true, name: true, email: true } },
        callLogs: {
          orderBy: { calledAt: "desc" },
          include: { agent: { select: { id: true, name: true } } },
        },
        order: {
          include: {
            items: true,
          },
        },
      },
    });
  });

  return NextResponse.json({ lead: updated });
}
