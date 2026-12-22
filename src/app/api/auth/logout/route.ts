import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { SESSION_COOKIE_NAME } from "@/lib/constants";
import { isHttpsRequest } from "@/lib/ip";
import { query } from "@/lib/db";

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (user) {
    await query(
      user.role === "AGENT"
        ? `UPDATE "User" SET "isActive" = false, "lastSeenAt" = NULL, "tokenVersion" = "tokenVersion" + 1, "updatedAt" = NOW() WHERE "id" = $1`
        : `UPDATE "User" SET "tokenVersion" = "tokenVersion" + 1, "updatedAt" = NOW() WHERE "id" = $1`,
      [user.userId]
    ).catch(() => {});
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(SESSION_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: isHttpsRequest(request),
    path: "/",
    maxAge: 0,
  });
  return response;
}
