import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { connectGmailImap } from "@/lib/gmail";

const imapConnectSchema = z.object({
  emailAddress: z.string().email(),
  appPassword: z.string().min(8),
  imapHost: z.string().optional(),
  imapPort: z.number().int().optional(),
  searchQuery: z.string().optional(),
});

export async function POST(request: Request) {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  const json = await request.json();
  const parsed = imapConnectSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid Gmail address and 16-character App Password are required." },
      { status: 400 }
    );
  }

  try {
    const result = await connectGmailImap(parsed.data);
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
