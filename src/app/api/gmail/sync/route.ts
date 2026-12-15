import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { emitRealtimeEvent } from "@/lib/events";
import { syncGmailLeads } from "@/lib/gmail";

export async function POST() {
  const auth = await requireSession(["ADMIN"]);
  if (auth.errorResponse) return auth.errorResponse;

  try {
    const result = await syncGmailLeads("MANUAL");
    emitRealtimeEvent("leads", "synced");
    return NextResponse.json(result);
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to sync Gmail leads.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
