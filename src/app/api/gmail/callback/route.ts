import { NextResponse } from "next/server";
import { handleGmailOAuthCallback } from "@/lib/gmail";

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const error = searchParams.get("error");

  if (error || !code) {
    const redirectUrl = new URL("/settings", request.url);
    redirectUrl.searchParams.set("gmail_error", error || "missing_code");
    return NextResponse.redirect(redirectUrl);
  }

  try {
    await handleGmailOAuthCallback(code);
    const redirectUrl = new URL("/settings", request.url);
    redirectUrl.searchParams.set("gmail", "connected");
    return NextResponse.redirect(redirectUrl);
  } catch (err) {
    console.error("Gmail OAuth callback error:", err);
    const redirectUrl = new URL("/settings", request.url);
    redirectUrl.searchParams.set("gmail_error", "oauth_exchange_failed");
    return NextResponse.redirect(redirectUrl);
  }
}
