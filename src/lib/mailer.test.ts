import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockQueryOne, mockSendMail, mockCreateTransport } = vi.hoisted(() => {
  const sendMail = vi.fn();
  const createTransport = vi.fn(() => ({ sendMail }));
  return {
    mockQueryOne: vi.fn(),
    mockSendMail: sendMail,
    mockCreateTransport: createTransport,
  };
});

vi.mock("./db", () => ({
  queryOne: mockQueryOne,
}));

vi.mock("nodemailer", () => ({
  default: { createTransport: mockCreateTransport },
  createTransport: mockCreateTransport,
}));

import {
  resolveSmtpConfig,
  sendManagerPasswordResetOtpEmail,
} from "./mailer";

describe("SMTP mailer helper", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.SMTP_HOST;
    delete process.env.SMTP_PORT;
    delete process.env.SMTP_USER;
    delete process.env.SMTP_PASS;
    delete process.env.SMTP_FROM;
    delete process.env.GMAIL_IMAP_EMAIL;
    delete process.env.GMAIL_EMAIL;
    delete process.env.GMAIL_IMAP_APP_PASSWORD;
    delete process.env.GMAIL_IMAP_PASSWORD;
    mockQueryOne.mockResolvedValue(null);
  });

  it("returns null when no SMTP or Gmail IMAP credentials exist", async () => {
    expect(await resolveSmtpConfig()).toBeNull();
  });

  it("falls back to Gmail IMAP credentials from .env for SMTP", async () => {
    process.env.GMAIL_IMAP_EMAIL = "alerts@lifechart.com";
    process.env.GMAIL_IMAP_APP_PASSWORD = "abcd efgh ijkl mnop";

    const cfg = await resolveSmtpConfig();
    expect(cfg).toEqual({
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      user: "alerts@lifechart.com",
      pass: "abcdefghijklmnop",
      from: "alerts@lifechart.com",
    });
  });

  it("prefers explicit SMTP_* env vars and sends OTP email", async () => {
    process.env.SMTP_HOST = "smtp.example.com";
    process.env.SMTP_PORT = "587";
    process.env.SMTP_USER = "noreply@lifechart.com";
    process.env.SMTP_PASS = "secret-pass";
    process.env.SMTP_FROM = "support@lifechart.com";
    mockSendMail.mockResolvedValue({ messageId: "msg-1" });

    await sendManagerPasswordResetOtpEmail({
      toEmail: "tech@lifechart.com",
      managerName: "Lifechart Manager",
      otp: "123456",
      expiresMinutes: 15,
    });

    expect(mockCreateTransport).toHaveBeenCalledWith(
      expect.objectContaining({
        host: "smtp.example.com",
        port: 587,
        secure: false,
        auth: { user: "noreply@lifechart.com", pass: "secret-pass" },
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 15000,
      })
    );
    expect(mockSendMail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "tech@lifechart.com",
        from: '"Lifechart Dashboard" <support@lifechart.com>',
      })
    );
  });
});
