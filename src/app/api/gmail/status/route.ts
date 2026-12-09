import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { DEFAULT_GMAIL_SEARCH_QUERY } from "@/lib/constants";
import { isGoogleOAuthConfigured, resolveGmailConnection } from "@/lib/gmail";
import { parseJsonBody } from "@/lib/http";
import { query, queryOne } from "@/lib/db";

export async function GET() {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  const [resolved, row, syncLogsRes] = await Promise.all([
    resolveGmailConnection(),
    queryOne<{
      searchQuery: string;
      autoSyncEnabled: boolean;
      autoSyncIntervalMinutes: number;
      lastSyncedAt: Date | null;
    }>(
      `SELECT "searchQuery", "autoSyncEnabled", "autoSyncIntervalMinutes", "lastSyncedAt"
       FROM "GmailConnection" WHERE "id" = 1`
    ),
    query<{
      id: string;
      triggeredBy: string;
      messagesScanned: number;
      leadsCreated: number;
      duplicatesSkipped: number;
      errors: string | null;
      createdAt: Date;
    }>(`SELECT * FROM "SyncLog" ORDER BY "createdAt" DESC LIMIT 10`),
  ]);
  const syncLogs = syncLogsRes.rows;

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

  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = updateSettingsSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid Gmail settings payload." },
      { status: 400 }
    );
  }

  const searchQueryVal = parsed.data.searchQuery?.trim() ?? null;
  const resetImapCursor = parsed.data.searchQuery !== undefined;
  const autoSyncEnabledVal = parsed.data.autoSyncEnabled ?? null;
  const intervalVal = parsed.data.autoSyncIntervalMinutes ?? null;

  const updated = await queryOne<{
    searchQuery: string;
    autoSyncEnabled: boolean;
    autoSyncIntervalMinutes: number;
  }>(
    `INSERT INTO "GmailConnection" ("id", "searchQuery", "autoSyncEnabled", "autoSyncIntervalMinutes", "updatedAt")
     VALUES (1, $1, $2, $3, NOW())
     ON CONFLICT ("id") DO UPDATE
     SET "searchQuery" = COALESCE($4, "GmailConnection"."searchQuery"),
         "lastImapUid" = CASE WHEN $5::boolean THEN NULL ELSE "GmailConnection"."lastImapUid" END,
         "imapUidValidity" = CASE WHEN $5::boolean THEN NULL ELSE "GmailConnection"."imapUidValidity" END,
         "autoSyncEnabled" = COALESCE($6, "GmailConnection"."autoSyncEnabled"),
         "autoSyncIntervalMinutes" = COALESCE($7, "GmailConnection"."autoSyncIntervalMinutes"),
         "updatedAt" = NOW()
     RETURNING "searchQuery", "autoSyncEnabled", "autoSyncIntervalMinutes"`,
    [
      searchQueryVal ?? DEFAULT_GMAIL_SEARCH_QUERY,
      autoSyncEnabledVal ?? true,
      intervalVal ?? 2,
      searchQueryVal,
      resetImapCursor,
      autoSyncEnabledVal,
      intervalVal,
    ]
  );

  return NextResponse.json({
    searchQuery: updated?.searchQuery,
    autoSyncEnabled: updated?.autoSyncEnabled,
    autoSyncIntervalMinutes: updated?.autoSyncIntervalMinutes,
  });
}

export async function DELETE() {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  await query(
    `INSERT INTO "GmailConnection" ("id", "updatedAt")
     VALUES (1, NOW())
     ON CONFLICT ("id") DO UPDATE
     SET "emailAddress" = NULL,
         "imapPassword" = NULL,
         "accessToken" = NULL,
         "refreshToken" = NULL,
         "expiryDate" = NULL,
         "lastImapUid" = NULL,
         "imapUidValidity" = NULL,
         "updatedAt" = NOW()`
  );

  return NextResponse.json({ ok: true });
}
