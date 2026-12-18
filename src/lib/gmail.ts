import dns from "node:dns/promises";
import net from "node:net";
import { google, gmail_v1 } from "googleapis";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { DEFAULT_GMAIL_SEARCH_QUERY } from "./constants";
import { decryptSecret, encryptSecret } from "./crypto";
import { assignLeadRoundRobin } from "./distribution";
import { parseMetaLeadEmail } from "./email-parser";
import { isPrivateOrLoopbackIp } from "./ip";
import { generateId, query, queryOne, withTransaction } from "./db";

const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/userinfo.email",
];

export interface ResolvedGmailConnection {
  source: "ENV" | "SETTINGS";
  authMethod: "IMAP" | "OAUTH2";
  emailAddress: string;
  imapHost: string;
  imapPort: number;
  imapPassword: string | null;
  accessToken: string | null;
  refreshToken: string | null;
  expiryDate: bigint | null;
  searchQuery: string;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  lastImapUid: number | null;
  imapUidValidity: number | null;
  lastSyncedAt: Date | null;
}

export function getEnvGmailImapConfig(): {
  emailAddress: string;
  appPassword: string;
  imapHost: string;
  imapPort: number;
} | null {
  const emailAddress =
    process.env.GMAIL_IMAP_EMAIL?.trim() ||
    process.env.GMAIL_EMAIL?.trim() ||
    "";
  const rawPassword =
    process.env.GMAIL_IMAP_APP_PASSWORD ||
    process.env.GMAIL_IMAP_PASSWORD ||
    "";
  const appPassword = rawPassword.replace(/\s+/g, "");
  const imapHost = process.env.GMAIL_IMAP_HOST?.trim() || "imap.gmail.com";
  const parsedPort = parseInt(process.env.GMAIL_IMAP_PORT || "993", 10);
  const imapPort = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 993;

  if (
    !emailAddress ||
    !appPassword ||
    emailAddress.startsWith("your-") ||
    appPassword.startsWith("your-")
  ) {
    return null;
  }

  return { emailAddress, appPassword, imapHost, imapPort };
}

export async function resolveGmailConnection(): Promise<ResolvedGmailConnection | null> {
  const row = await queryOne<{
    id: number;
    authMethod: string;
    emailAddress: string | null;
    accessToken: string | null;
    refreshToken: string | null;
    expiryDate: string | number | null;
    imapHost: string | null;
    imapPort: number | null;
    imapPassword: string | null;
    lastImapUid: number | null;
    imapUidValidity: number | null;
    searchQuery: string;
    lastSyncedAt: Date | null;
    autoSyncEnabled: boolean;
    autoSyncIntervalMinutes: number;
  }>(`SELECT * FROM "GmailConnection" WHERE "id" = 1`);
  const defaultQuery =
    process.env.GMAIL_DEFAULT_QUERY?.trim() || DEFAULT_GMAIL_SEARCH_QUERY;
  const searchQuery = row?.searchQuery?.trim() || defaultQuery;
  const autoSyncEnabled = row?.autoSyncEnabled ?? true;
  const autoSyncIntervalMinutes = row?.autoSyncIntervalMinutes ?? 2;

  const envImap = getEnvGmailImapConfig();
  if (envImap) {
    const sameMailbox = row?.emailAddress?.trim() === envImap.emailAddress;
    return {
      source: "ENV",
      authMethod: "IMAP",
      emailAddress: envImap.emailAddress,
      imapHost: envImap.imapHost,
      imapPort: envImap.imapPort,
      imapPassword: envImap.appPassword,
      accessToken: null,
      refreshToken: null,
      expiryDate: null,
      searchQuery,
      autoSyncEnabled,
      autoSyncIntervalMinutes,
      lastImapUid: sameMailbox ? row?.lastImapUid ?? null : null,
      imapUidValidity: sameMailbox ? row?.imapUidValidity ?? null : null,
      lastSyncedAt: sameMailbox ? row?.lastSyncedAt ?? null : null,
    };
  }

  if (!row) {
    return null;
  }

  const decryptedImapPassword = decryptSecret(row.imapPassword);
  if (row.authMethod === "IMAP" && row.emailAddress && decryptedImapPassword) {
    return {
      source: "SETTINGS",
      authMethod: "IMAP",
      emailAddress: row.emailAddress,
      imapHost: row.imapHost || "imap.gmail.com",
      imapPort: row.imapPort || 993,
      imapPassword: decryptedImapPassword,
      accessToken: null,
      refreshToken: null,
      expiryDate: null,
      searchQuery,
      autoSyncEnabled,
      autoSyncIntervalMinutes,
      lastImapUid: row.lastImapUid,
      imapUidValidity: row.imapUidValidity ?? null,
      lastSyncedAt: row.lastSyncedAt,
    };
  }

  const decryptedAccessToken = decryptSecret(row.accessToken);
  const decryptedRefreshToken = decryptSecret(row.refreshToken);
  if (decryptedAccessToken || decryptedRefreshToken) {
    return {
      source: "SETTINGS",
      authMethod: "OAUTH2",
      emailAddress: row.emailAddress ?? "",
      imapHost: row.imapHost || "imap.gmail.com",
      imapPort: row.imapPort || 993,
      imapPassword: null,
      accessToken: decryptedAccessToken,
      refreshToken: decryptedRefreshToken,
      expiryDate: row.expiryDate ? BigInt(row.expiryDate) : null,
      searchQuery,
      autoSyncEnabled,
      autoSyncIntervalMinutes,
      lastImapUid: null,
      imapUidValidity: null,
      lastSyncedAt: row.lastSyncedAt,
    };
  }

  return null;
}

export function isGoogleOAuthConfigured(): boolean {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim() || "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim() || "";
  const redirectUri = process.env.GOOGLE_REDIRECT_URI?.trim() || "";
  return Boolean(
    clientId.endsWith(".apps.googleusercontent.com") &&
      clientSecret &&
      !clientSecret.startsWith("your-") &&
      redirectUri
  );
}

export function createOAuth2Client() {
  if (!isGoogleOAuthConfigured()) {
    throw new Error(
      "Google OAuth credentials are not configured in .env (GOOGLE_CLIENT_ID ending in .apps.googleusercontent.com, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI)."
    );
  }
  return new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_REDIRECT_URI
  );
}

export function getGmailAuthUrl(state?: string): string {
  const oauth2Client = createOAuth2Client();
  return oauth2Client.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: GMAIL_SCOPES,
    state,
  });
}

export async function handleGmailOAuthCallback(code: string): Promise<{
  emailAddress: string | null;
}> {
  const oauth2Client = createOAuth2Client();
  const { tokens } = await oauth2Client.getToken(code);
  oauth2Client.setCredentials(tokens);

  const oauth2 = google.oauth2({ version: "v2", auth: oauth2Client });
  const userInfo = await oauth2.userinfo.get();
  const emailAddress = userInfo.data.email ?? null;

  const defaultQuery =
    process.env.GMAIL_DEFAULT_QUERY || DEFAULT_GMAIL_SEARCH_QUERY;
  await query(
    `INSERT INTO "GmailConnection" ("id", "authMethod", "emailAddress", "accessToken", "refreshToken", "expiryDate", "searchQuery", "updatedAt")
     VALUES (1, 'OAUTH2', $1, $2, $3, $4, $5, NOW())
     ON CONFLICT ("id") DO UPDATE
     SET "authMethod" = 'OAUTH2',
         "emailAddress" = EXCLUDED."emailAddress",
         "accessToken" = COALESCE(EXCLUDED."accessToken", "GmailConnection"."accessToken"),
         "refreshToken" = COALESCE(EXCLUDED."refreshToken", "GmailConnection"."refreshToken"),
         "expiryDate" = COALESCE(EXCLUDED."expiryDate", "GmailConnection"."expiryDate"),
         "updatedAt" = NOW()`,
    [
      emailAddress,
      tokens.access_token ? encryptSecret(tokens.access_token) : null,
      tokens.refresh_token ? encryptSecret(tokens.refresh_token) : null,
      tokens.expiry_date ?? null,
      defaultQuery,
    ]
  );

  return { emailAddress };
}

function isBlockedIpAddress(ip: string): boolean {
  if (isPrivateOrLoopbackIp(ip)) return true;
  if (ip.startsWith("169.254.") || ip.startsWith("0.") || ip.startsWith("100.64.")) {
    return true;
  }
  const lower = ip.toLowerCase();
  if (
    lower === "::1" ||
    lower === "::" ||
    lower.startsWith("fe80:") ||
    lower.startsWith("fc") ||
    lower.startsWith("fd")
  ) {
    return true;
  }
  return false;
}

async function assertSafePublicImapHost(
  host: string,
  port: number
): Promise<void> {
  if (port !== 993) {
    throw new Error("Only TLS IMAP on port 993 is supported.");
  }
  const clean = host.trim().toLowerCase();
  if (
    !clean ||
    clean === "localhost" ||
    clean.endsWith(".local") ||
    clean.endsWith(".internal") ||
    !/^[a-z0-9.-]+$/.test(clean)
  ) {
    throw new Error("Invalid IMAP hostname.");
  }
  if (net.isIP(clean)) {
    if (isBlockedIpAddress(clean)) {
      throw new Error("Private or internal IMAP IP addresses are not allowed.");
    }
    return;
  }
  const records = await dns.lookup(clean, { all: true });
  if (records.length === 0 || records.some((r) => isBlockedIpAddress(r.address))) {
    throw new Error("IMAP host resolves to a disallowed internal IP address.");
  }
}

export async function connectGmailImap(params: {
  emailAddress: string;
  appPassword: string;
  imapHost?: string;
  imapPort?: number;
  searchQuery?: string;
}): Promise<{ emailAddress: string }> {
  const emailAddress = params.emailAddress.trim();
  const cleanPass = params.appPassword.replace(/\s+/g, "");
  const imapHost = params.imapHost?.trim() || "imap.gmail.com";
  const imapPort = params.imapPort ?? 993;

  await assertSafePublicImapHost(imapHost, imapPort);

  const client = new ImapFlow({
    host: imapHost,
    port: imapPort,
    secure: true,
    auth: {
      user: emailAddress,
      pass: cleanPass,
    },
    logger: false,
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 20000,
  });

  try {
    await client.connect();
    await client.logout();
  } catch (err) {
    client.close();
    console.error("IMAP connect error:", err);
    throw new Error(
      `Failed to authenticate with ${imapHost}. Make sure IMAP is enabled and you are using a 16-character Gmail App Password.`
    );
  }

  const existing = await queryOne<{ searchQuery: string | null }>(
    `SELECT "searchQuery" FROM "GmailConnection" WHERE "id" = 1`
  );
  const searchQueryStr =
    params.searchQuery?.trim() ||
    existing?.searchQuery ||
    process.env.GMAIL_DEFAULT_QUERY || DEFAULT_GMAIL_SEARCH_QUERY;

  const encryptedPass = encryptSecret(cleanPass);

  await query(
    `INSERT INTO "GmailConnection" ("id", "authMethod", "emailAddress", "imapHost", "imapPort", "imapPassword", "lastImapUid", "imapUidValidity", "searchQuery", "updatedAt")
     VALUES (1, 'IMAP', $1, $2, $3, $4, NULL, NULL, $5, NOW())
     ON CONFLICT ("id") DO UPDATE
     SET "authMethod" = 'IMAP',
         "emailAddress" = EXCLUDED."emailAddress",
         "imapHost" = EXCLUDED."imapHost",
         "imapPort" = EXCLUDED."imapPort",
         "imapPassword" = EXCLUDED."imapPassword",
         "lastImapUid" = NULL,
         "imapUidValidity" = NULL,
         "searchQuery" = EXCLUDED."searchQuery",
         "updatedAt" = NOW()`,
    [emailAddress, imapHost, imapPort, encryptedPass, searchQueryStr]
  );

  return { emailAddress };
}

function decodeBase64Url(data?: string | null): string {
  if (!data) return "";
  const normalized = data.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(normalized, "base64").toString("utf-8");
}

function extractEmailBody(payload?: gmail_v1.Schema$MessagePart): string {
  if (!payload) return "";

  if (payload.mimeType === "text/plain" && payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }

  if (payload.parts && payload.parts.length > 0) {
    for (const part of payload.parts) {
      if (part.mimeType === "text/plain" && part.body?.data) {
        return decodeBase64Url(part.body.data);
      }
    }
    for (const part of payload.parts) {
      if (part.mimeType === "text/html" && part.body?.data) {
        return decodeBase64Url(part.body.data);
      }
    }
    for (const part of payload.parts) {
      const nested = extractEmailBody(part);
      if (nested) return nested;
    }
  }

  if (payload.body?.data) {
    return decodeBase64Url(payload.body.data);
  }

  return "";
}

let syncInProgress = false;

async function syncGmailImapLeads(
  connection: {
    emailAddress: string | null;
    imapHost: string;
    imapPort: number;
    imapPassword: string | null;
    searchQuery: string;
    lastImapUid: number | null;
    imapUidValidity: number | null;
  },
  triggeredBy: "MANUAL" | "AUTO"
) {
  if (!connection.emailAddress || !connection.imapPassword) {
    throw new Error("Gmail IMAP credentials are not saved yet.");
  }

  const imapHost = connection.imapHost || "imap.gmail.com";
  const imapPort = connection.imapPort || 993;
  await assertSafePublicImapHost(imapHost, imapPort);

  const client = new ImapFlow({
    host: imapHost,
    port: imapPort,
    secure: true,
    auth: {
      user: connection.emailAddress,
      pass: connection.imapPassword,
    },
    logger: false,
    connectionTimeout: 20000,
    greetingTimeout: 10000,
    socketTimeout: 30000,
  });

  let messagesScanned = 0;
  let leadsCreated = 0;
  let duplicatesSkipped = 0;
  const errorMessages: string[] = [];
  let watermark = connection.lastImapUid ?? 0;
  let maxSeenUid = watermark;
  let currentUidValidity: number | null = connection.imapUidValidity;

  await client.connect();

  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      const mailboxUidValidity =
        typeof client.mailbox === "object" && client.mailbox?.uidValidity
          ? Number(client.mailbox.uidValidity)
          : null;
      if (
        mailboxUidValidity !== null &&
        currentUidValidity !== null &&
        mailboxUidValidity !== currentUidValidity
      ) {
        watermark = 0;
        maxSeenUid = 0;
      }
      if (mailboxUidValidity !== null) {
        currentUidValidity = mailboxUidValidity;
      }

      let uids = await client.search(
        { gmraw: connection.searchQuery },
        { uid: true }
      );

      // Fallback for non-Gmail IMAP servers if X-GM-RAW isn't supported
      if (uids === false) {
        uids = await client.search({ all: true }, { uid: true });
      }

      const allUids = (Array.isArray(uids) ? uids : []).sort((a, b) => a - b);
      const incrementalUids =
        watermark > 0 ? allUids.filter((u) => u > watermark) : allUids;
      // Process chronologically (oldest-first) in batches of 200 so watermark advances fairly without skipping older emails
      const batchUids = incrementalUids.slice(0, 200);

      if (batchUids.length > 0) {
        for await (const msg of client.fetch(
          batchUids,
          { uid: true, envelope: true, internalDate: true, source: true },
          { uid: true }
        )) {
          if (msg.uid > maxSeenUid) {
            maxSeenUid = msg.uid;
          }
          messagesScanned += 1;

          const dedupId =
            msg.envelope?.messageId?.trim() ||
            `imap-uid-${currentUidValidity ?? 0}-${msg.uid}`;

          const existing = await queryOne<{ id: string }>(
            `SELECT "id" FROM "Lead" WHERE "gmailMessageId" = $1`,
            [dedupId]
          );
          if (existing) {
            duplicatesSkipped += 1;
            continue;
          }

          try {
            if (!msg.source) {
              errorMessages.push(`UID ${msg.uid}: Empty message source`);
              continue;
            }

            const parsedEmail = await simpleParser(msg.source);
            const subject =
              parsedEmail.subject || msg.envelope?.subject || "";
            const body =
              parsedEmail.text?.trim() ||
              (typeof parsedEmail.html === "string" ? parsedEmail.html : "") ||
              "";

            const parsedLead = parseMetaLeadEmail(body, subject, {
              ignoreEmails: connection.emailAddress
                ? [connection.emailAddress]
                : [],
            });
            if (!parsedLead) {
              errorMessages.push(
                `UID ${msg.uid} (${subject || "no subject"}): Could not extract lead fields`
              );
              continue;
            }

            const receivedAt =
              parsedEmail.date ??
              (msg.internalDate instanceof Date
                ? msg.internalDate
                : new Date());

            await withTransaction(async (tx) => {
              const leadId = generateId();
              await tx.query(
                `INSERT INTO "Lead" (
                   "id", "gmailMessageId", "source", "name", "phone", "email",
                   "campaignName", "formName", "city", "disease", "notes", "rawEmailSnippet",
                   "status", "receivedAt", "createdAt", "updatedAt"
                 ) VALUES ($1, $2, 'GMAIL_IMAP', $3, $4, $5, $6, $7, $8, $9, $10, $11, 'NEW', $12, NOW(), NOW())`,
                [
                  leadId,
                  dedupId,
                  parsedLead.name,
                  parsedLead.phone,
                  parsedLead.email,
                  parsedLead.campaignName,
                  parsedLead.formName,
                  parsedLead.city,
                  parsedLead.disease,
                  parsedLead.notes,
                  body.slice(0, 1200),
                  receivedAt,
                ]
              );

              await assignLeadRoundRobin(tx, leadId);
            });

            leadsCreated += 1;
          } catch (err) {
            const message =
              err instanceof Error ? err.message : "Unknown IMAP parse error";
            errorMessages.push(`UID ${msg.uid}: ${message}`);
          }
        }
      }
    } finally {
      lock.release();
    }
  } finally {
    await client.logout().catch(() => client.close());
  }

  const imapErrors = errorMessages.length > 0 ? errorMessages.join("; ") : null;

  await withTransaction(async (tx) => {
    const nextUid = maxSeenUid > watermark ? maxSeenUid : null;
    await tx.query(
      `INSERT INTO "GmailConnection" (
         "id", "authMethod", "emailAddress", "imapHost", "imapPort", "searchQuery",
         "lastSyncedAt", "lastImapUid", "imapUidValidity", "updatedAt"
       ) VALUES (1, 'IMAP', $1, $2, $3, $4, NOW(), $5, $6, NOW())
       ON CONFLICT ("id") DO UPDATE
       SET "authMethod" = 'IMAP',
           "emailAddress" = EXCLUDED."emailAddress",
           "imapHost" = EXCLUDED."imapHost",
           "imapPort" = EXCLUDED."imapPort",
           "searchQuery" = EXCLUDED."searchQuery",
           "lastSyncedAt" = NOW(),
           "lastImapUid" = COALESCE($5, "GmailConnection"."lastImapUid"),
           "imapUidValidity" = COALESCE($6, "GmailConnection"."imapUidValidity"),
           "updatedAt" = NOW()`,
      [
        connection.emailAddress,
        connection.imapHost || "imap.gmail.com",
        connection.imapPort || 993,
        connection.searchQuery,
        nextUid,
        currentUidValidity,
      ]
    );
    await tx.query(
      `INSERT INTO "SyncLog" ("id", "triggeredBy", "messagesScanned", "leadsCreated", "duplicatesSkipped", "errors", "createdAt")
       VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
      [generateId(), triggeredBy, messagesScanned, leadsCreated, duplicatesSkipped, imapErrors]
    );
  });

  return {
    messagesScanned,
    leadsCreated,
    duplicatesSkipped,
    errors: imapErrors,
  };
}

export async function syncGmailLeads(
  triggeredBy: "MANUAL" | "AUTO" = "MANUAL"
): Promise<{
  messagesScanned: number;
  leadsCreated: number;
  duplicatesSkipped: number;
  errors: string | null;
}> {
  if (syncInProgress) {
    throw new Error("A Gmail sync is already in progress.");
  }

  syncInProgress = true;
  try {
    const connection = await resolveGmailConnection();

    if (!connection) {
      throw new Error(
        "Gmail is not connected yet. Connect Gmail in Settings or configure GMAIL_IMAP_EMAIL & GMAIL_IMAP_APP_PASSWORD in .env."
      );
    }

    if (
      connection.authMethod === "IMAP" &&
      connection.emailAddress &&
      connection.imapPassword
    ) {
      return await syncGmailImapLeads(connection, triggeredBy);
    }

    if (!connection.accessToken && !connection.refreshToken) {
      throw new Error("Gmail is not connected yet. Connect Gmail in Settings first.");
    }

    const oauth2Client = createOAuth2Client();
    oauth2Client.setCredentials({
      access_token: connection.accessToken ?? undefined,
      refresh_token: connection.refreshToken ?? undefined,
      expiry_date: connection.expiryDate ? Number(connection.expiryDate) : undefined,
    });

    oauth2Client.on("tokens", async (tokens) => {
      await query(
        `UPDATE "GmailConnection"
         SET "accessToken" = COALESCE($1, "accessToken"),
             "refreshToken" = COALESCE($2, "refreshToken"),
             "expiryDate" = COALESCE($3, "expiryDate"),
             "updatedAt" = NOW()
         WHERE "id" = 1`,
        [
          tokens.access_token ? encryptSecret(tokens.access_token) : null,
          tokens.refresh_token ? encryptSecret(tokens.refresh_token) : null,
          tokens.expiry_date ?? null,
        ]
      );
    });

    const gmail = google.gmail({ version: "v1", auth: oauth2Client });
    // Narrow query incrementally using lastSyncedAt (minus a 10-minute safety overlap)
    const afterClause = connection.lastSyncedAt
      ? ` after:${Math.max(0, Math.floor(connection.lastSyncedAt.getTime() / 1000) - 600)}`
      : "";
    const listRes = await gmail.users.messages.list({
      userId: "me",
      q: `(${connection.searchQuery})${afterClause}`,
      maxResults: 200,
    });

    const messageRefs = (listRes.data.messages ?? []).filter(
      (r): r is { id: string } => Boolean(r.id)
    );
    const existingRows =
      messageRefs.length > 0
        ? (
            await query<{ gmailMessageId: string | null }>(
              `SELECT "gmailMessageId" FROM "Lead" WHERE "gmailMessageId" = ANY($1::text[])`,
              [messageRefs.map((r) => r.id)]
            )
          ).rows
        : [];
    const existingIds = new Set(
      existingRows.map((r) => r.gmailMessageId).filter(Boolean)
    );

    let messagesScanned = 0;
    let leadsCreated = 0;
    let duplicatesSkipped = 0;
    const oauthErrorMessages: string[] = [];

    for (const ref of messageRefs) {
      messagesScanned += 1;

      if (existingIds.has(ref.id)) {
        duplicatesSkipped += 1;
        continue;
      }

      try {
        const msgRes = await gmail.users.messages.get({
          userId: "me",
          id: ref.id,
          format: "full",
        });

        const headers = msgRes.data.payload?.headers ?? [];
        const subject =
          headers.find((h) => h.name?.toLowerCase() === "subject")?.value ?? "";
        const body =
          extractEmailBody(msgRes.data.payload) || msgRes.data.snippet || "";
        const parsed = parseMetaLeadEmail(body, subject, {
          ignoreEmails: connection.emailAddress ? [connection.emailAddress] : [],
        });

        if (!parsed) {
          oauthErrorMessages.push(`Message ${ref.id}: Could not extract lead fields`);
          continue;
        }

        const receivedAt = msgRes.data.internalDate
          ? new Date(Number(msgRes.data.internalDate))
          : new Date();

        await withTransaction(async (tx) => {
          const leadId = generateId();
          await tx.query(
            `INSERT INTO "Lead" (
               "id", "gmailMessageId", "source", "name", "phone", "email",
               "campaignName", "formName", "city", "disease", "notes", "rawEmailSnippet",
               "status", "receivedAt", "createdAt", "updatedAt"
             ) VALUES ($1, $2, 'GMAIL', $3, $4, $5, $6, $7, $8, $9, $10, $11, 'NEW', $12, NOW(), NOW())`,
            [
              leadId,
              ref.id,
              parsed.name,
              parsed.phone,
              parsed.email,
              parsed.campaignName,
              parsed.formName,
              parsed.city,
              parsed.disease,
              parsed.notes,
              body.slice(0, 1200),
              receivedAt,
            ]
          );

          await assignLeadRoundRobin(tx, leadId);
        });

        leadsCreated += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown parse error";
        oauthErrorMessages.push(`Message ${ref.id}: ${message}`);
      }
    }

    const oauthErrors =
      oauthErrorMessages.length > 0 ? oauthErrorMessages.join("; ") : null;

    await withTransaction(async (tx) => {
      await tx.query(
        `UPDATE "GmailConnection" SET "lastSyncedAt" = NOW(), "updatedAt" = NOW() WHERE "id" = 1`
      );
      await tx.query(
        `INSERT INTO "SyncLog" ("id", "triggeredBy", "messagesScanned", "leadsCreated", "duplicatesSkipped", "errors", "createdAt")
         VALUES ($1, $2, $3, $4, $5, $6, NOW())`,
        [generateId(), triggeredBy, messagesScanned, leadsCreated, duplicatesSkipped, oauthErrors]
      );
    });

    return {
      messagesScanned,
      leadsCreated,
      duplicatesSkipped,
      errors: oauthErrors,
    };
  } finally {
    syncInProgress = false;
  }
}
