import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPrisma } = vi.hoisted(() => ({
  mockPrisma: {
    gmailConnection: {
      findUnique: vi.fn(),
    },
  },
}));

vi.mock("./prisma", () => ({
  prisma: mockPrisma,
}));

import { getEnvGmailImapConfig, resolveGmailConnection } from "./gmail";

describe("Gmail env configuration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GMAIL_IMAP_EMAIL;
    delete process.env.GMAIL_EMAIL;
    delete process.env.GMAIL_IMAP_APP_PASSWORD;
    delete process.env.GMAIL_IMAP_PASSWORD;
    delete process.env.GMAIL_IMAP_HOST;
    delete process.env.GMAIL_IMAP_PORT;
    delete process.env.GMAIL_DEFAULT_QUERY;
    mockPrisma.gmailConnection.findUnique.mockResolvedValue(null);
  });

  it("ignores placeholder env values from .env.example", () => {
    process.env.GMAIL_IMAP_EMAIL = "your-gmail@gmail.com";
    process.env.GMAIL_IMAP_APP_PASSWORD = "your-16-char-app-password";
    expect(getEnvGmailImapConfig()).toBeNull();
  });

  it("resolves IMAP connection from .env and strips spaces from app password", async () => {
    process.env.GMAIL_IMAP_EMAIL = "leads@company.com";
    process.env.GMAIL_IMAP_APP_PASSWORD = "abcd efgh ijkl mnop";
    process.env.GMAIL_DEFAULT_QUERY = 'subject:"New lead"';

    const resolved = await resolveGmailConnection();
    expect(resolved).not.toBeNull();
    expect(resolved?.source).toBe("ENV");
    expect(resolved?.authMethod).toBe("IMAP");
    expect(resolved?.emailAddress).toBe("leads@company.com");
    expect(resolved?.imapPassword).toBe("abcdefghijklmnop");
    expect(resolved?.searchQuery).toBe('subject:"New lead"');
  });

  it("preserves lastImapUid when DB row matches .env mailbox", async () => {
    process.env.GMAIL_IMAP_EMAIL = "leads@company.com";
    process.env.GMAIL_IMAP_APP_PASSWORD = "abcdefghijklmnop";
    mockPrisma.gmailConnection.findUnique.mockResolvedValue({
      id: 1,
      authMethod: "IMAP",
      emailAddress: "leads@company.com",
      imapHost: "imap.gmail.com",
      imapPort: 993,
      imapPassword: null,
      accessToken: null,
      refreshToken: null,
      expiryDate: null,
      searchQuery: "from:facebookmail.com",
      autoSyncEnabled: true,
      autoSyncIntervalMinutes: 5,
      lastImapUid: 42,
      lastSyncedAt: new Date("2026-12-08T00:00:00Z"),
    });

    const resolved = await resolveGmailConnection();
    expect(resolved?.lastImapUid).toBe(42);
    expect(resolved?.autoSyncIntervalMinutes).toBe(5);
  });

  it("falls back to DB settings when .env IMAP is not set", async () => {
    mockPrisma.gmailConnection.findUnique.mockResolvedValue({
      id: 1,
      authMethod: "OAUTH2",
      emailAddress: "oauth@company.com",
      imapHost: "imap.gmail.com",
      imapPort: 993,
      imapPassword: null,
      accessToken: "tok",
      refreshToken: "ref",
      expiryDate: null,
      searchQuery: "from:privyr.com",
      autoSyncEnabled: true,
      autoSyncIntervalMinutes: 2,
      lastImapUid: null,
      lastSyncedAt: null,
    });

    const resolved = await resolveGmailConnection();
    expect(resolved?.source).toBe("SETTINGS");
    expect(resolved?.authMethod).toBe("OAUTH2");
    expect(resolved?.emailAddress).toBe("oauth@company.com");
  });
});
