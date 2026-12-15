import { NextResponse } from "next/server";
import { z } from "zod";
import { hashPassword, requireSession } from "@/lib/auth";
import { queryOne } from "@/lib/db";
import { parseJsonBody } from "@/lib/http";
import { emitRealtimeEvent } from "@/lib/events";

const updateStaffSchema = z.object({
  isActive: z.boolean().optional(),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters.")
    .max(128, "Password must be at most 128 characters.")
    .optional(),
});

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireSession(["ADMIN"]);
  if (auth.errorResponse) return auth.errorResponse;

  const { id } = await context.params;
  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = updateStaffSchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid update payload." },
      { status: 400 }
    );
  }

  const existing = await queryOne<{ id: string; role: string }>(
    `SELECT "id", "role" FROM "User" WHERE "id" = $1`,
    [id]
  );
  if (!existing || existing.role !== "TEAM_LEAD") {
    return NextResponse.json({ error: "Staff user not found." }, { status: 404 });
  }

  const updates: string[] = [];
  const values: unknown[] = [];
  let idx = 1;

  if (typeof parsed.data.isActive === "boolean") {
    updates.push(`"isActive" = $${idx++}`);
    values.push(parsed.data.isActive);
  }

  if (parsed.data.password) {
    const hash = await hashPassword(parsed.data.password);
    updates.push(`"passwordHash" = $${idx++}`);
    values.push(hash);
    updates.push(`"tokenVersion" = "tokenVersion" + 1`);
  }

  if (updates.length === 0) {
    return NextResponse.json({ error: "No changes provided." }, { status: 400 });
  }

  updates.push(`"updatedAt" = NOW()`);
  values.push(id);

  const updated = await queryOne<{
    id: string;
    name: string;
    email: string | null;
    role: string;
    isActive: boolean;
  }>(
    `UPDATE "User" SET ${updates.join(", ")} WHERE "id" = $${idx}
     RETURNING "id", "name", "email", "role", "isActive"`,
    values
  );

  emitRealtimeEvent("agents", "updated");
  return NextResponse.json({ user: updated });
}
