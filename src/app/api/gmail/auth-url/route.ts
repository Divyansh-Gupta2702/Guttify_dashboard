import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { getGmailAuthUrl, isGoogleOAuthConfigured } from "@/lib/gmail";

export async function GET() {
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

  const url = getGmailAuthUrl(auth.user.userId);
  return NextResponse.json({ configured: true, url });
}
