import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { syncLifechartCatalog } from "@/lib/products";

export async function POST() {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const result = await syncLifechartCatalog();
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to sync products from LifeChart Ayurveda.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
