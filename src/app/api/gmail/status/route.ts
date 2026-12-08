import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { DEFAULT_GMAIL_SEARCH_QUERY } from "@/lib/constants";
import { isGoogleOAuthConfigured, resolveGmailConnection } from "@/lib/gmail";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  const [resolved, row, syncLogs] = await Promise.all([
    resolveGmailConnection(),
    prisma.gmailConnection.findUnique({ where: { id: 1 } }),
    prisma.syncLog.findMany({ orderBy: { createdAt: "desc" }, take: 10 }),
  ]);

  const defaultQuery =
    process.env.GMAIL_DEFAULT_QUERY?.trim() || DEFAULT_GMAIL_SEARCH_QUERY;

  return NextResponse.json({
    oauthConfigured: isGoogleOAuthConfigured(),
    connected: Boolean(resolved),
    source: resolved?.source ?? null,
    authMethod: resolved?.authMethod ?? null,
    emailAddress: resolved?.emailAddress || null,
    searchQuery: resolved?.searchQuery ?? row?.searchQuery ?? defaultQuery,
    autoSyncEnabled: resolved?.autoSyncEnabled ?? row?.autoSyncEnabled ?? true,
    autoSyncIntervalMinutes:
      resolved?.autoSyncIntervalMinutes ?? row?.autoSyncIntervalMinutes ?? 2,
    lastSyncedAt:
      (resolved?.lastSyncedAt ?? row?.lastSyncedAt)?.toISOString() ?? null,
    syncLogs: syncLogs.map((l) => ({
      ...l,
      createdAt: l.createdAt.toISOString(),
    })),
  });
}

const updateSettingsSchema = z.object({
  searchQuery: z.string().min(1).max(300).optional(),
  autoSyncEnabled: z.boolean().optional(),
  autoSyncIntervalMinutes: z.number().int().min(1).max(60).optional(),
});

export async function PATCH(request: Request) {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  const json = await request.json();
  const parsed = updateSettingsSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid Gmail settings payload." },
      { status: 400 }
    );
  }

  const updateData: Record<string, unknown> = {};
  if (parsed.data.searchQuery !== undefined) {
    updateData.searchQuery = parsed.data.searchQuery.trim();
    updateData.lastImapUid = null;
  }
  if (parsed.data.autoSyncEnabled !== undefined) {
    updateData.autoSyncEnabled = parsed.data.autoSyncEnabled;
  }
  if (parsed.data.autoSyncIntervalMinutes !== undefined) {
    updateData.autoSyncIntervalMinutes = parsed.data.autoSyncIntervalMinutes;
  }

  const updated = await prisma.gmailConnection.upsert({
    where: { id: 1 },
    update: updateData,
    create: {
      id: 1,
      searchQuery: parsed.data.searchQuery?.trim() ?? DEFAULT_GMAIL_SEARCH_QUERY,
      autoSyncEnabled: parsed.data.autoSyncEnabled ?? true,
      autoSyncIntervalMinutes: parsed.data.autoSyncIntervalMinutes ?? 2,
    },
  });

  return NextResponse.json({
    searchQuery: updated.searchQuery,
    autoSyncEnabled: updated.autoSyncEnabled,
    autoSyncIntervalMinutes: updated.autoSyncIntervalMinutes,
  });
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
      lastImapUid: null,
    },
    create: { id: 1 },
  });

  return NextResponse.json({ ok: true });
}
