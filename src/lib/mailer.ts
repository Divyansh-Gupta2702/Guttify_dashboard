import nodemailer from "nodemailer";
import { decryptSecret } from "./crypto";
import { getEnvGmailImapConfig } from "./gmail";
import { queryOne } from "./db";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export async function resolveSmtpConfig(): Promise<SmtpConfig | null> {
  const smtpUser = process.env.SMTP_USER?.trim() || "";
  const smtpPass = (process.env.SMTP_PASS || "").replace(/\s+/g, "");
  const smtpHost = process.env.SMTP_HOST?.trim() || "smtp.gmail.com";
  const parsedPort = parseInt(process.env.SMTP_PORT || "465", 10);
  const smtpPort = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 465;
  const smtpFrom = process.env.SMTP_FROM?.trim() || smtpUser;

  if (
    smtpUser &&
    smtpPass &&
    !smtpUser.startsWith("your-") &&
    !smtpPass.startsWith("your-")
  ) {
    return {
      host: smtpHost,
      port: smtpPort,
      secure: smtpPort === 465,
      user: smtpUser,
      pass: smtpPass,
      from: smtpFrom || smtpUser,
    };
  }

  const envImap = getEnvGmailImapConfig();
  if (envImap) {
    return {
      host: process.env.SMTP_HOST?.trim() || "smtp.gmail.com",
      port: Number.isFinite(parsedPort) && process.env.SMTP_PORT ? smtpPort : 465,
      secure: (Number.isFinite(parsedPort) && process.env.SMTP_PORT ? smtpPort : 465) === 465,
      user: envImap.emailAddress,
      pass: envImap.appPassword,
      from: smtpFrom || envImap.emailAddress,
    };
  }

  const dbConn = await queryOne<{
    authMethod: string;
    emailAddress: string | null;
    imapPassword: string | null;
  }>(`SELECT "authMethod", "emailAddress", "imapPassword" FROM "GmailConnection" WHERE "id" = 1`);
  const decryptedDbPass = decryptSecret(dbConn?.imapPassword);
  if (
    dbConn?.authMethod === "IMAP" &&
    dbConn.emailAddress &&
    decryptedDbPass
  ) {
    return {
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      user: dbConn.emailAddress,
      pass: decryptedDbPass,
      from: dbConn.emailAddress,
    };
  }

  return null;
}

export async function sendManagerPasswordResetOtpEmail(params: {
  toEmail: string;
  managerName: string;
  otp: string;
  expiresMinutes: number;
}): Promise<void> {
  const smtp = await resolveSmtpConfig();
  if (!smtp) {
    throw new Error(
      "SMTP is not configured. Set SMTP_USER/SMTP_PASS or GMAIL_IMAP_EMAIL/GMAIL_IMAP_APP_PASSWORD in .env (or connect Gmail IMAP in Settings)."
    );
  }

  const transporter = nodemailer.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: {
      user: smtp.user,
      pass: smtp.pass,
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
  });

  const text = [
    `Hello ${params.managerName},`,
    "",
    `Your Lifechart Dashboard password reset code is: ${params.otp}`,
    "",
    `This code expires in ${params.expiresMinutes} minutes. If you did not request this reset, you can safely ignore this email.`,
  ].join("\n");

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; color: #0f172a;">
      <h2 style="margin-bottom: 8px;">Lifechart Dashboard Password Reset</h2>
      <p>Hello ${escapeHtml(params.managerName)},</p>
      <p>Use the verification code below to reset your Manager password:</p>
      <div style="margin: 18px 0; padding: 14px 18px; background: #eef2ff; border-radius: 8px; font-size: 26px; font-weight: bold; letter-spacing: 6px; text-align: center; color: #3730a3;">
        ${params.otp}
      </div>
      <p style="font-size: 13px; color: #475569;">This code expires in ${params.expiresMinutes} minutes. If you did not request a password reset, you can ignore this email.</p>
    </div>
  `;

  await transporter.sendMail({
    from: `"Lifechart Dashboard" <${smtp.from}>`,
    to: params.toEmail,
    subject: "Lifechart Dashboard — Password Reset Verification Code",
    text,
    html,
  });
}
