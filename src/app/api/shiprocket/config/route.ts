import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { parseJsonBody } from "@/lib/http";
import { emitRealtimeEvent } from "@/lib/events";
import { query, queryOne } from "@/lib/db";
import { connectShiprocket } from "@/lib/shiprocket";

export async function GET() {
  const auth = await requireSession(["ADMIN"]);
  if (auth.errorResponse) return auth.errorResponse;

  const cfg = await queryOne<{
    email: string | null;
    password: string | null;
    pickupPostcode: string;
    tokenFetchedAt: Date | null;
  }>(
    `SELECT "email", "password", "pickupPostcode", "tokenFetchedAt" FROM "ShiprocketConfig" WHERE "id" = 1`
  );
  const envEmail = process.env.SHIPROCKET_EMAIL?.trim() || "";
  const envPassword = process.env.SHIPROCKET_PASSWORD || "";
  const envPickup = process.env.SHIPROCKET_PICKUP_POSTCODE?.trim() || "";

  const envConfigured = Boolean(envEmail && envPassword);
  const dbConfigured = Boolean(cfg?.email && cfg?.password);

  return NextResponse.json({
    connected: envConfigured || dbConfigured,
    source: envConfigured ? "ENV" : dbConfigured ? "SETTINGS" : null,
    email: envConfigured ? envEmail : cfg?.email ?? null,
    pickupPostcode:
      (envConfigured ? envPickup : cfg?.pickupPostcode) ||
      envPickup ||
      cfg?.pickupPostcode ||
      "110030",
    tokenFetchedAt: cfg?.tokenFetchedAt?.toISOString() ?? null,
  });
}

const connectSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
  pickupPostcode: z.string().regex(/^[1-9][0-9]{5}$/, "Enter a valid 6-digit pickup pincode."),
});

export async function POST(request: Request) {
  const auth = await requireSession(["ADMIN"]);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = connectSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Valid Shiprocket API email, password, and 6-digit pickup pincode are required.",
      },
      { status: 400 }
    );
  }

  try {
    const result = await connectShiprocket(parsed.data);
    emitRealtimeEvent("settings", "shiprocket_connected");
    return NextResponse.json({
      connected: true,
      email: result.email,
      pickupPostcode: result.pickupPostcode,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to authenticate with Shiprocket.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function DELETE() {
  const auth = await requireSession(["ADMIN"]);
  if (auth.errorResponse) return auth.errorResponse;

  await query(
    `INSERT INTO "ShiprocketConfig" ("id", "updatedAt")
     VALUES (1, NOW())
     ON CONFLICT ("id") DO UPDATE
     SET "email" = NULL, "password" = NULL, "token" = NULL, "tokenFetchedAt" = NULL, "updatedAt" = NOW()`
  );

  emitRealtimeEvent("settings", "shiprocket_disconnected");
  return NextResponse.json({ ok: true });
}
