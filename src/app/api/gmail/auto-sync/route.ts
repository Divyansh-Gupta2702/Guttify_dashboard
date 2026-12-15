import { NextResponse } from "next/server";
import { timingSafeEqualStrings } from "@/lib/crypto";
import { resolveGmailConnection, syncGmailLeads } from "@/lib/gmail";
import { emitRealtimeEvent } from "@/lib/events";
import { expireOfflineAgents } from "@/lib/presence";
import { pool } from "@/lib/db";

export async function POST(request: Request) {
  const expectedSecret = process.env.INTERNAL_CRON_SECRET || "";
  const providedSecret = request.headers.get("x-internal-cron-secret") || "";

  if (!expectedSecret || !timingSafeEqualStrings(providedSecret, expectedSecret)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  await expireOfflineAgents(pool);

  const conn = await resolveGmailConnection();
  if (!conn) {
    return NextResponse.json({ skipped: true, reason: "gmail_not_connected" });
  }
  if (!conn.autoSyncEnabled) {
    return NextResponse.json({ skipped: true, reason: "auto_sync_disabled" });
  }

  const intervalMs = Math.max(1, conn.autoSyncIntervalMinutes || 2) * 60 * 1000;
  if (conn.lastSyncedAt && Date.now() - conn.lastSyncedAt.getTime() < intervalMs) {
    return NextResponse.json({ skipped: true, reason: "interval_not_elapsed" });
  }

  try {
    const result = await syncGmailLeads("AUTO");
    if (result.leadsCreated > 0) {
      emitRealtimeEvent("leads", "auto_synced");
    }
    return NextResponse.json({ skipped: false, ...result });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Background Gmail sync failed.";
    return NextResponse.json({ skipped: true, error: message }, { status: 500 });
  }
}
