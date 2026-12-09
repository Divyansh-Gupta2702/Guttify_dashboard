import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { timingSafeEqualStrings } from "@/lib/crypto";
import { handleGmailOAuthCallback } from "@/lib/gmail";
import { getPublicOriginFromRequest, isHttpsRequest } from "@/lib/ip";

const GMAIL_OAUTH_STATE_COOKIE = "gmail_oauth_state";

export async function GET(request: Request) {
  const origin = getPublicOriginFromRequest(request);
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) {
    return NextResponse.redirect(new URL("/login", origin));
  }

  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const error = searchParams.get("error");
  const returnedState = searchParams.get("state") || "";

  const cookieStore = await cookies();
  const expectedState = cookieStore.get(GMAIL_OAUTH_STATE_COOKIE)?.value || "";

  const clearStateCookie = (res: NextResponse) => {
    res.cookies.set(GMAIL_OAUTH_STATE_COOKIE, "", {
      httpOnly: true,
      sameSite: "lax",
      secure: isHttpsRequest(request),
      path: "/",
      maxAge: 0,
    });
    return res;
  };

  if (
    !expectedState ||
    !returnedState ||
    !timingSafeEqualStrings(expectedState, returnedState) ||
    !returnedState.startsWith(`${auth.user.userId}:`)
  ) {
    const redirectUrl = new URL("/settings", origin);
    redirectUrl.searchParams.set("gmail_error", "invalid_oauth_state");
    return clearStateCookie(NextResponse.redirect(redirectUrl));
  }

  if (error || !code) {
    const redirectUrl = new URL("/settings", origin);
    redirectUrl.searchParams.set("gmail_error", error || "missing_code");
    return clearStateCookie(NextResponse.redirect(redirectUrl));
  }

  try {
    await handleGmailOAuthCallback(code);
    const redirectUrl = new URL("/settings", origin);
    redirectUrl.searchParams.set("gmail", "connected");
    return clearStateCookie(NextResponse.redirect(redirectUrl));
  } catch (err) {
    console.error("Gmail OAuth callback error:", err);
    const redirectUrl = new URL("/settings", origin);
    redirectUrl.searchParams.set("gmail_error", "oauth_exchange_failed");
    return clearStateCookie(NextResponse.redirect(redirectUrl));
  }
}
