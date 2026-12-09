import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getGmailAuthUrl, isGoogleOAuthConfigured } from "@/lib/gmail";
import { isHttpsRequest } from "@/lib/ip";

const GMAIL_OAUTH_STATE_COOKIE = "gmail_oauth_state";

export async function GET(request: Request) {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  if (!isGoogleOAuthConfigured()) {
    return NextResponse.json({
      configured: false,
      url: null,
      message:
        "Google OAuth credentials are not configured in .env. Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to connect a live Gmail inbox.",
    });
  }

  const nonce = crypto.randomBytes(24).toString("hex");
  const state = `${auth.user.userId}:${nonce}`;
  const url = getGmailAuthUrl(state);

  const response = NextResponse.json({ configured: true, url });
  response.cookies.set(GMAIL_OAUTH_STATE_COOKIE, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: isHttpsRequest(request),
    path: "/",
    maxAge: 600,
  });
  return response;
}
