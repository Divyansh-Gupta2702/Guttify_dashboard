import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { DEFAULT_GMAIL_SEARCH_QUERY } from "@/lib/constants";
import { isGoogleOAuthConfigured } from "@/lib/gmail";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  const [connection, syncLogs] = await Promise.all([
    prisma.gmailConnection.findUnique({ where: { id: 1 } }),
    prisma.syncLog.findMany({ orderBy: { createdAt: "desc" }, take: 10 }),
  ]);

  const imapConnected = Boolean(
    connection?.authMethod === "IMAP" &&
      connection?.emailAddress &&
      connection?.imapPassword
  );
  const oauthConnected = Boolean(
    connection?.refreshToken || connection?.accessToken
  );

  return NextResponse.json({
    oauthConfigured: isGoogleOAuthConfigured(),
    connected: imapConnected || oauthConnected,
    authMethod: imapConnected ? "IMAP" : oauthConnected ? "OAUTH2" : null,
    emailAddress: connection?.emailAddress ?? null,
    searchQuery: connection?.searchQuery ?? DEFAULT_GMAIL_SEARCH_QUERY,
    lastSyncedAt: connection?.lastSyncedAt?.toISOString() ?? null,
    syncLogs: syncLogs.map((l) => ({
      ...l,
      createdAt: l.createdAt.toISOString(),
    })),
  });
}

const updateQuerySchema = z.object({
  searchQuery: z.string().min(1).max(300),
});

export async function PATCH(request: Request) {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  const json = await request.json();
  const parsed = updateQuerySchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid Gmail search query is required." },
      { status: 400 }
    );
  }

  const updated = await prisma.gmailConnection.upsert({
    where: { id: 1 },
    update: { searchQuery: parsed.data.searchQuery.trim() },
    create: { id: 1, searchQuery: parsed.data.searchQuery.trim() },
  });

  return NextResponse.json({ searchQuery: updated.searchQuery });
}

export async function DELETE() {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  await prisma.gmailConnection.upsert({
    where: { id: 1 },
    update: {
      emailAddress: null,
      imapPassword: null,
      accessToken: null,
      refreshToken: null,
      expiryDate: null,
    },
    create: { id: 1 },
  });

  return NextResponse.json({ ok: true });
}
