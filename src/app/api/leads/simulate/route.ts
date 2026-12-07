import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { assignLeadRoundRobin } from "@/lib/distribution";
import { parseMetaLeadEmail } from "@/lib/email-parser";
import { prisma } from "@/lib/prisma";
import { buildSimulatedMetaEmail } from "@/lib/simulator";

const simulateSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("batch"),
    count: z.number().int().min(1).max(20).default(3),
  }),
  z.object({
    mode: z.literal("raw"),
    subject: z.string().optional(),
    body: z.string().min(5),
  }),
]);

export async function POST(request: Request) {
  const auth = await requireSession(["MANAGER"]);
  if (auth.errorResponse) return auth.errorResponse;

  const json = await request.json();
  const parsedBody = simulateSchema.safeParse(json);
  if (!parsedBody.success) {
    return NextResponse.json(
      { error: "Invalid simulation request payload." },
      { status: 400 }
    );
  }

  const emailsToIngest: Array<{ subject?: string; body: string }> = [];

  if (parsedBody.data.mode === "batch") {
    const existingCount = await prisma.lead.count();
    for (let i = 0; i < parsedBody.data.count; i++) {
      emailsToIngest.push(buildSimulatedMetaEmail(existingCount + i));
    }
  } else {
    emailsToIngest.push({
      subject: parsedBody.data.subject,
      body: parsedBody.data.body,
    });
  }

  const connection = await prisma.gmailConnection.findUnique({
    where: { id: 1 },
    select: { emailAddress: true },
  });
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

    const result = await prisma.$transaction(async (tx) => {
      const lead = await tx.lead.create({
        data: {
          source: "SIMULATOR",
          name: extracted.name,
          phone: extracted.phone,
          email: extracted.email,
          campaignName: extracted.campaignName,
          formName: extracted.formName,
          city: extracted.city,
          notes: extracted.notes,
          rawEmailSnippet: mail.body.slice(0, 1200),
          status: "NEW",
        },
      });

      const assignment = await assignLeadRoundRobin(tx, lead.id);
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

  await prisma.syncLog.create({
    data: {
      triggeredBy: "SIMULATOR",
      messagesScanned: emailsToIngest.length,
      leadsCreated: createdLeads.length,
      duplicatesSkipped: 0,
      errors: errors.length > 0 ? errors.join("; ") : null,
    },
  });

  return NextResponse.json({
    leadsCreated: createdLeads.length,
    leads: createdLeads,
  });
}
