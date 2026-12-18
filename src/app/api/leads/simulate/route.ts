import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { assignLeadRoundRobin } from "@/lib/distribution";
import { parseMetaLeadEmail } from "@/lib/email-parser";
import { parseJsonBody } from "@/lib/http";
import { emitRealtimeEvent } from "@/lib/events";
import { generateId, query, queryOne, withTransaction } from "@/lib/db";
import { buildSimulatedMetaEmail } from "@/lib/simulator";

const simulateSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("batch"),
    count: z.number().int().min(1).max(20).default(3),
  }),
  z.object({
    mode: z.literal("raw"),
    subject: z.string().max(500).optional(),
    body: z.string().min(5).max(100_000),
  }),
]);

export async function POST(request: Request) {
  const auth = await requireSession(["ADMIN"]);
  if (auth.errorResponse) return auth.errorResponse;

  const reqBody = await parseJsonBody(request);
  if (reqBody.errorResponse) return reqBody.errorResponse;

  const parsedBody = simulateSchema.safeParse(reqBody.data);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: "Invalid simulation request payload." },
      { status: 400 }
    );
  }

  const emailsToIngest: Array<{ subject?: string; body: string }> = [];

  if (parsedBody.data.mode === "batch") {
    const countRow = await queryOne<{ count: number }>(
      `SELECT COUNT(*)::int AS "count" FROM "Lead"`
    );
    const existingCount = countRow?.count ?? 0;
    for (let i = 0; i < parsedBody.data.count; i++) {
      emailsToIngest.push(buildSimulatedMetaEmail(existingCount + i));
    }
  } else {
    emailsToIngest.push({
      subject: parsedBody.data.subject,
      body: parsedBody.data.body,
    });
  }

  const connection = await queryOne<{ emailAddress: string | null }>(
    `SELECT "emailAddress" FROM "GmailConnection" WHERE "id" = 1`
  );
  const ignoreEmails = connection?.emailAddress ? [connection.emailAddress] : [];

  const createdLeads = [];
  const errors: string[] = [];

  for (const mail of emailsToIngest) {
    const extracted = parseMetaLeadEmail(mail.body, mail.subject, {
      ignoreEmails,
    });
    if (!extracted) {
      errors.push("Could not parse name or phone from email body.");
      continue;
    }

    const result = await withTransaction(async (tx) => {
      const leadId = generateId();
      const leadRes = await tx.query(
        `INSERT INTO "Lead" (
           "id", "source", "name", "phone", "email", "campaignName", "formName",
           "city", "disease", "notes", "rawEmailSnippet", "status", "receivedAt", "createdAt", "updatedAt"
         ) VALUES ($1, 'SIMULATOR', $2, $3, $4, $5, $6, $7, $8, $9, $10, 'NEW', NOW(), NOW(), NOW())
         RETURNING *`,
        [
          leadId,
          extracted.name,
          extracted.phone,
          extracted.email,
          extracted.campaignName,
          extracted.formName,
          extracted.city,
          extracted.disease,
          extracted.notes,
          mail.body.slice(0, 1200),
        ]
      );
      const lead = leadRes.rows[0];

      const assignment = await assignLeadRoundRobin(tx, leadId);
      return {
        ...lead,
        assignedAgentId: assignment.assignedAgentId,
        assignedAgentName: assignment.assignedAgentName,
      };
    });

    createdLeads.push(result);
  }

  if (createdLeads.length === 0 && errors.length > 0) {
    return NextResponse.json({ error: errors[0] }, { status: 400 });
  }

  await query(
    `INSERT INTO "SyncLog" ("id", "triggeredBy", "messagesScanned", "leadsCreated", "duplicatesSkipped", "errors", "createdAt")
     VALUES ($1, 'SIMULATOR', $2, $3, 0, $4, NOW())`,
    [
      generateId(),
      emailsToIngest.length,
      createdLeads.length,
      errors.length > 0 ? errors.join("; ") : null,
    ]
  );

  if (createdLeads.length > 0) {
    emitRealtimeEvent("leads", "simulated");
  }

  return NextResponse.json({
    leadsCreated: createdLeads.length,
    leads: createdLeads,
  });
}
