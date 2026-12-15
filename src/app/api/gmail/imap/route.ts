import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { connectGmailImap } from "@/lib/gmail";
import { parseJsonBody } from "@/lib/http";
import { emitRealtimeEvent } from "@/lib/events";

const imapConnectSchema = z.object({
  emailAddress: z.string().trim().email().max(254),
  appPassword: z.string().min(8).max(128),
  imapHost: z.string().trim().max(253).optional(),
  imapPort: z.number().int().min(1).max(65535).optional(),
  searchQuery: z.string().trim().max(300).optional(),
});

export async function POST(request: Request) {
  const auth = await requireSession(["ADMIN"]);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = imapConnectSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid Gmail address and 16-character App Password are required." },
      { status: 400 }
    );
  }

  try {
    const result = await connectGmailImap(parsed.data);
    emitRealtimeEvent("settings", "gmail_connected");
    return NextResponse.json({
      connected: true,
      authMethod: "IMAP",
      emailAddress: result.emailAddress,
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Failed to connect via IMAP.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
