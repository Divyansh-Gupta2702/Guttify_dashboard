import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, requireSession } from "@/lib/auth";
import { generateId, query, queryOne } from "@/lib/db";
import { parseJsonBody } from "@/lib/http";
import { emitRealtimeEvent } from "@/lib/events";

const STAFF_ROLES = ["TEAM_LEAD"] as const;

export async function GET() {
  const auth = await requireSession(["ADMIN"]);
  if (auth.errorResponse) return auth.errorResponse;

  const res = await query<{
    id: string;
    name: string;
    email: string | null;
    role: string;
    approvalStatus: string;
    isActive: boolean;
    lastSeenAt: Date | null;
    createdAt: Date;
  }>(
    `SELECT "id", "name", "email", "role", "approvalStatus", "isActive", "lastSeenAt", "createdAt"
     FROM "User"
     WHERE "role" = 'TEAM_LEAD'
     ORDER BY "isActive" DESC, "createdAt" ASC`
  );

  emitRealtimeEvent("agents", "created");
  return NextResponse.json({ users: res.rows });
}

const createStaffSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters.")
    .max(100, "Name must be at most 100 characters."),
  email: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .max(254, "Email is too long."),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters.")
    .max(128, "Password must be at most 128 characters."),
  role: z.enum(STAFF_ROLES, {
    message: "Role must be TEAM_LEAD.",
  }),
});

export async function POST(request: Request) {
  const auth = await requireSession(["ADMIN"]);
  if (auth.errorResponse) return auth.errorResponse;

  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = createStaffSchema.safeParse(body.data);
  if (!parsed.success) {
    emitRealtimeEvent("agents", "created");
  return NextResponse.json(
      {
        error:
          parsed.error.issues[0]?.message ||
          "Valid name, email, password (min 6 chars), and role are required.",
      },
      { status: 400 }
    );
  }

  const normalizedEmail = parsed.data.email.toLowerCase();

  const existing = await queryOne<{ id: string }>(
    `SELECT "id" FROM "User" WHERE LOWER("email") = $1`,
    [normalizedEmail]
  );
  if (existing) {
    emitRealtimeEvent("agents", "created");
  return NextResponse.json(
      { error: `An account with email ${normalizedEmail} already exists.` },
      { status: 409 }
    );
  }

  const passwordHash = await hashPassword(parsed.data.password);

  const user = await queryOne<{
    id: string;
    name: string;
    email: string | null;
    role: string;
    approvalStatus: string;
    isActive: boolean;
    createdAt: Date;
  }>(
    `INSERT INTO "User" (
       "id", "name", "email", "passwordHash", "role",
       "approvalStatus", "isActive", "createdAt", "updatedAt"
     ) VALUES ($1, $2, $3, $4, $5, 'APPROVED', true, NOW(), NOW())
     RETURNING "id", "name", "email", "role", "approvalStatus", "isActive", "createdAt"`,
    [generateId(), parsed.data.name, normalizedEmail, passwordHash, parsed.data.role]
  );

  emitRealtimeEvent("agents", "created");
  return NextResponse.json(
    {
      user,
      message: `Team Lead account created for ${normalizedEmail}.`,
    },
    { status: 201 }
  );
}
