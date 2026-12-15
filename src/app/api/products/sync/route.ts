import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { emitRealtimeEvent } from "@/lib/events";
import { syncProductCatalog } from "@/lib/products";
import { checkRateLimit } from "@/lib/rate-limit";

export async function POST() {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  const limit = checkRateLimit("products:sync:global", 2, 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      {
        error: `Product catalog was just synced. Try again in ${limit.retryAfterSeconds} seconds.`,
      },
      { status: 429 }
    );
  }

  try {
    const result = await syncProductCatalog();
    emitRealtimeEvent("products", "synced");
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error
        ? err.message
        : "Failed to sync product catalogs.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
