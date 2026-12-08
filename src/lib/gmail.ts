import { google, gmail_v1 } from "googleapis";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { DEFAULT_GMAIL_SEARCH_QUERY } from "./constants";
import { assignLeadRoundRobin } from "./distribution";
import { parseMetaLeadEmail } from "./email-parser";
import { prisma } from "./prisma";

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
  const row = await prisma.gmailConnection.findUnique({ where: { id: 1 } });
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
      lastSyncedAt: sameMailbox ? row?.lastSyncedAt ?? null : null,
    };
  }

  if (!row) {
    return null;
  }

  if (row.authMethod === "IMAP" && row.emailAddress && row.imapPassword) {
    return {
      source: "SETTINGS",
      authMethod: "IMAP",
      emailAddress: row.emailAddress,
      imapHost: row.imapHost || "imap.gmail.com",
      imapPort: row.imapPort || 993,
      imapPassword: row.imapPassword,
      accessToken: null,
      refreshToken: null,
      expiryDate: null,
      searchQuery,
      autoSyncEnabled,
      autoSyncIntervalMinutes,
      lastImapUid: row.lastImapUid,
      lastSyncedAt: row.lastSyncedAt,
    };
  }

  if (row.accessToken || row.refreshToken) {
    return {
      source: "SETTINGS",
      authMethod: "OAUTH2",
      emailAddress: row.emailAddress ?? "",
      imapHost: row.imapHost || "imap.gmail.com",
      imapPort: row.imapPort || 993,
      imapPassword: null,
      accessToken: row.accessToken,
      refreshToken: row.refreshToken,
      expiryDate: row.expiryDate,
      searchQuery,
      autoSyncEnabled,
      autoSyncIntervalMinutes,
      lastImapUid: null,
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

  await prisma.gmailConnection.upsert({
    where: { id: 1 },
    update: {
      authMethod: "OAUTH2",
      emailAddress,
      accessToken: tokens.access_token ?? undefined,
      refreshToken: tokens.refresh_token ?? undefined,
      expiryDate: tokens.expiry_date ? BigInt(tokens.expiry_date) : undefined,
    },
    create: {
      id: 1,
      authMethod: "OAUTH2",
      emailAddress,
      accessToken: tokens.access_token ?? null,
      refreshToken: tokens.refresh_token ?? null,
      expiryDate: tokens.expiry_date ? BigInt(tokens.expiry_date) : null,
      searchQuery:
        process.env.GMAIL_DEFAULT_QUERY || DEFAULT_GMAIL_SEARCH_QUERY,
    },
  });

  return { emailAddress };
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

  const client = new ImapFlow({
    host: imapHost,
    port: imapPort,
    secure: imapPort === 993,
    auth: {
      user: emailAddress,
      pass: cleanPass,
    },
    logger: false,
    connectionTimeout: 15000,
    greetingTimeout: 10000,
  });

  try {
    await client.connect();
    await client.logout();
  } catch (err) {
    client.close();
    const reason = err instanceof Error ? err.message : "Authentication failed";
    throw new Error(
      `Failed to connect to ${imapHost}: ${reason}. Make sure IMAP is enabled and you are using a 16-character Gmail App Password.`
    );
  }

  const existing = await prisma.gmailConnection.findUnique({ where: { id: 1 } });
  const query =
    params.searchQuery?.trim() ||
    existing?.searchQuery ||
    process.env.GMAIL_DEFAULT_QUERY || DEFAULT_GMAIL_SEARCH_QUERY;

  await prisma.gmailConnection.upsert({
    where: { id: 1 },
    update: {
      authMethod: "IMAP",
      emailAddress,
      imapHost,
      imapPort,
      imapPassword: cleanPass,
      lastImapUid: null,
      searchQuery: query,
    },
    create: {
      id: 1,
      authMethod: "IMAP",
      emailAddress,
      imapHost,
      imapPort,
      imapPassword: cleanPass,
      lastImapUid: null,
      searchQuery: query,
    },
  });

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
  },
  triggeredBy: "MANUAL" | "AUTO"
) {
  if (!connection.emailAddress || !connection.imapPassword) {
    throw new Error("Gmail IMAP credentials are not saved yet.");
  }

  const client = new ImapFlow({
    host: connection.imapHost || "imap.gmail.com",
    port: connection.imapPort || 993,
    secure: (connection.imapPort || 993) === 993,
    auth: {
      user: connection.emailAddress,
      pass: connection.imapPassword,
    },
    logger: false,
    connectionTimeout: 20000,
  });

  let messagesScanned = 0;
  let leadsCreated = 0;
  let duplicatesSkipped = 0;
  const errorMessages: string[] = [];
  const watermark = connection.lastImapUid ?? 0;
  let maxSeenUid = watermark;

  await client.connect();

  try {
    const lock = await client.getMailboxLock("INBOX");
    try {
      let uids = await client.search(
        { gmraw: connection.searchQuery },
        { uid: true }
      );

      // Fallback for non-Gmail IMAP servers if X-GM-RAW isn't supported
      if (uids === false) {
        uids = await client.search({ all: true }, { uid: true });
      }

      const allUids = Array.isArray(uids) ? uids : [];
      const incrementalUids =
        watermark > 0 ? allUids.filter((u) => u > watermark) : allUids;
      const recentUids = incrementalUids.slice(-200);

      if (recentUids.length > 0) {
        for await (const msg of client.fetch(
          recentUids,
          { uid: true, envelope: true, internalDate: true, source: true },
          { uid: true }
        )) {
          if (msg.uid > maxSeenUid) {
            maxSeenUid = msg.uid;
          }
          messagesScanned += 1;

          const dedupId =
            msg.envelope?.messageId?.trim() || `imap-uid-${msg.uid}`;

          const existing = await prisma.lead.findUnique({
            where: { gmailMessageId: dedupId },
            select: { id: true },
          });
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

            await prisma.$transaction(async (tx) => {
              const lead = await tx.lead.create({
                data: {
                  gmailMessageId: dedupId,
                  source: "GMAIL_IMAP",
                  name: parsedLead.name,
                  phone: parsedLead.phone,
                  email: parsedLead.email,
                  campaignName: parsedLead.campaignName,
                  formName: parsedLead.formName,
                  city: parsedLead.city,
                  notes: parsedLead.notes,
                  rawEmailSnippet: body.slice(0, 1200),
                  status: "NEW",
                  receivedAt,
                },
              });

              await assignLeadRoundRobin(tx, lead.id);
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

  await prisma.$transaction([
    prisma.gmailConnection.upsert({
      where: { id: 1 },
      update: {
        authMethod: "IMAP",
        emailAddress: connection.emailAddress,
        imapHost: connection.imapHost || "imap.gmail.com",
        imapPort: connection.imapPort || 993,
        searchQuery: connection.searchQuery,
        lastSyncedAt: new Date(),
        ...(maxSeenUid > watermark ? { lastImapUid: maxSeenUid } : {}),
      },
      create: {
        id: 1,
        authMethod: "IMAP",
        emailAddress: connection.emailAddress,
        imapHost: connection.imapHost || "imap.gmail.com",
        imapPort: connection.imapPort || 993,
        searchQuery: connection.searchQuery,
        lastSyncedAt: new Date(),
        ...(maxSeenUid > watermark ? { lastImapUid: maxSeenUid } : {}),
      },
    }),
    prisma.syncLog.create({
      data: {
        triggeredBy,
        messagesScanned,
        leadsCreated,
        duplicatesSkipped,
        errors: imapErrors,
      },
    }),
  ]);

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
      await prisma.gmailConnection.update({
        where: { id: 1 },
        data: {
          accessToken: tokens.access_token ?? undefined,
          refreshToken: tokens.refresh_token ?? undefined,
          expiryDate: tokens.expiry_date ? BigInt(tokens.expiry_date) : undefined,
        },
      });
    });

    const gmail = google.gmail({ version: "v1", auth: oauth2Client });
    const listRes = await gmail.users.messages.list({
      userId: "me",
      q: connection.searchQuery,
      maxResults: 200,
    });

    const messageRefs = listRes.data.messages ?? [];
    let messagesScanned = 0;
    let leadsCreated = 0;
    let duplicatesSkipped = 0;
    const oauthErrorMessages: string[] = [];

    for (const ref of messageRefs) {
      if (!ref.id) continue;
      messagesScanned += 1;

      const existing = await prisma.lead.findUnique({
        where: { gmailMessageId: ref.id },
        select: { id: true },
      });
      if (existing) {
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

        await prisma.$transaction(async (tx) => {
          const lead = await tx.lead.create({
            data: {
              gmailMessageId: ref.id,
              source: "GMAIL",
              name: parsed.name,
              phone: parsed.phone,
              email: parsed.email,
              campaignName: parsed.campaignName,
              formName: parsed.formName,
              city: parsed.city,
              notes: parsed.notes,
              rawEmailSnippet: body.slice(0, 1200),
              status: "NEW",
              receivedAt,
            },
          });

          await assignLeadRoundRobin(tx, lead.id);
        });

        leadsCreated += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : "Unknown parse error";
        oauthErrorMessages.push(`Message ${ref.id}: ${message}`);
      }
    }

    const oauthErrors =
      oauthErrorMessages.length > 0 ? oauthErrorMessages.join("; ") : null;

    await prisma.$transaction([
      prisma.gmailConnection.update({
        where: { id: 1 },
        data: { lastSyncedAt: new Date() },
      }),
      prisma.syncLog.create({
        data: {
          triggeredBy,
          messagesScanned,
          leadsCreated,
          duplicatesSkipped,
          errors: oauthErrors,
        },
      }),
    ]);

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
