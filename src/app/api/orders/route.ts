import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const status = searchParams.get("status");

  const where: Record<string, unknown> = {};
  if (auth.user.role === "AGENT") {
    where.agentId = auth.user.userId;
  }
  if (status && status !== "ALL") {
    where.status = status;
  }

  const orders = await prisma.order.findMany({
    where,
    orderBy: { createdAt: "desc" },
    include: {
      lead: {
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          city: true,
          campaignName: true,
        },
      },
      agent: { select: { id: true, name: true, email: true } },
      manager: { select: { id: true, name: true } },
      items: true,
    },
  });

  return NextResponse.json({ orders });
}
