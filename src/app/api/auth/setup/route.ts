import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, signSessionToken } from "@/lib/auth";
import { SESSION_COOKIE_NAME } from "@/lib/constants";
import { generateId, queryOne, withTransaction } from "@/lib/db";
import { parseJsonBody } from "@/lib/http";
import { isHttpsRequest } from "@/lib/ip";

const setupSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Full name must be at least 2 characters.")
    .max(100, "Full name must be at most 100 characters."),
  email: z.string().trim().email("Enter a valid email address.").max(254),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters.")
    .max(128, "Password must be at most 128 characters."),
});

export async function GET() {
  const row = await queryOne<{ count: number }>(
    `SELECT COUNT(*)::int AS "count" FROM "User" WHERE "role" = 'MANAGER'`
  );
  return NextResponse.json({ needsSetup: (row?.count ?? 0) === 0 });
}

export async function POST(request: Request) {
  try {
    const body = await parseJsonBody(request);
    if (body.errorResponse) return body.errorResponse;

    const parsed = setupSchema.safeParse(body.data);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ||
            "Valid name, email, and password (min 8 chars) are required.",
        },
        { status: 400 }
      );
    }

    const email = parsed.data.email.trim().toLowerCase();
    const passwordHash = await hashPassword(parsed.data.password);

    const created = await withTransaction(async (tx) => {
      await tx.query(`LOCK TABLE "User" IN EXCLUSIVE MODE`);
      const existing = await tx.query<{ count: number }>(
        `SELECT COUNT(*)::int AS "count" FROM "User" WHERE "role" = 'MANAGER'`
      );
      if ((existing.rows[0]?.count ?? 0) > 0) {
        return null;
      }

      const id = generateId();
      const res = await tx.query<{
        id: string;
        name: string;
        email: string;
        role: string;
        tokenVersion: number;
      }>(
        `INSERT INTO "User" (
           "id", "name", "email", "passwordHash", "role", "approvalStatus", "isActive", "createdAt", "updatedAt"
         ) VALUES ($1, $2, $3, $4, 'MANAGER', 'APPROVED', true, NOW(), NOW())
         RETURNING "id", "name", "email", "role", "tokenVersion"`,
        [id, parsed.data.name.trim(), email, passwordHash]
      );
      return res.rows[0];
    });

    if (!created) {
      return NextResponse.json(
        { error: "Manager account has already been set up." },
        { status: 403 }
      );
    }

    const token = await signSessionToken(
      {
        userId: created.id,
        role: "MANAGER",
        email: created.email,
        registeredIp: null,
        name: created.name,
        tokenVersion: created.tokenVersion,
      },
      "1d"
    );

    const response = NextResponse.json({ user: created }, { status: 201 });
    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "strict",
      secure: isHttpsRequest(request),
      path: "/",
    });
    return response;
  } catch (error) {
    console.error("Initial setup error:", error);
    return NextResponse.json(
      { error: "Failed to complete initial setup." },
      { status: 500 }
    );
  }
}
