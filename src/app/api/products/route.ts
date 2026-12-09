import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { query } from "@/lib/db";
import { ensureProductCatalogSeeded } from "@/lib/products";

export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  await ensureProductCatalogSeeded();

  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q")?.trim() ?? "";

  const productsRes = await query(
    q
      ? `SELECT * FROM "Product"
         WHERE "title" ILIKE $1 OR "handle" ILIKE $1 OR "productType" ILIKE $1
         ORDER BY "title" ASC`
      : `SELECT * FROM "Product" ORDER BY "title" ASC`,
    q ? [`%${q}%`] : undefined
  );
  const products = productsRes.rows;

  return NextResponse.json({ products });
}
