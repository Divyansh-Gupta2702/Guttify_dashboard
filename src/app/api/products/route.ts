import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { ensureProductCatalogSeeded } from "@/lib/products";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  await ensureProductCatalogSeeded();

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim().toLowerCase() ?? "";

  const all = await prisma.product.findMany({
    orderBy: { title: "asc" },
  });

  const products = q
    ? all.filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.handle.toLowerCase().includes(q) ||
          (p.productType?.toLowerCase().includes(q) ?? false)
      )
    : all;

  return NextResponse.json({ products });
}
