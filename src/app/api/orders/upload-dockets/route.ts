import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import {
  extractDocketRows,
  matchDocketRows,
  type ConfirmedOrderCandidate,
} from "@/lib/docket-upload";
import { query, withTransaction } from "@/lib/db";
import { emitRealtimeEvent } from "@/lib/events";
import { parseJsonBody } from "@/lib/http";

const applySchema = z.object({
  updates: z
    .array(
      z.object({
        orderId: z.string().trim().min(1).max(100),
        docketId: z.string().trim().min(1).max(120),
      })
    )
    .min(1)
    .max(500),
});

export async function POST(request: Request) {
  const auth = await requireSession(["ADMIN", "DISPATCH_EXECUTIVE"]);
  if (auth.errorResponse) return auth.errorResponse;

  const contentType = request.headers.get("content-type") || "";

  // Mode 1: Upload Excel/CSV file -> Parse & Preview matches
  if (contentType.includes("multipart/form-data")) {
    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(
        { error: "Please upload a valid Excel (.xlsx, .xls) or CSV file." },
        { status: 400 }
      );
    }

    if (file.size > 5 * 1024 * 1024) {
      return NextResponse.json(
        { error: "File size must be under 5 MB." },
        { status: 400 }
      );
    }

    let records: Array<Record<string, unknown>> = [];
    try {
      const arrayBuffer = await file.arrayBuffer();
      const workbook = XLSX.read(Buffer.from(arrayBuffer), { type: "buffer" });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        return NextResponse.json(
          { error: "The uploaded spreadsheet has no sheets." },
          { status: 400 }
        );
      }
      const sheet = workbook.Sheets[firstSheetName];
      records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: "",
      });
    } catch {
      return NextResponse.json(
        { error: "Could not read the uploaded Excel/CSV file." },
        { status: 400 }
      );
    }

    const { rows, docketColumnFound } = extractDocketRows(records);
    if (!docketColumnFound) {
      return NextResponse.json(
        {
          error:
            'Could not find a "Dockit ID" (or "Docket ID" / "AWB" / "Tracking") column in the first sheet.',
        },
        { status: 400 }
      );
    }

    if (rows.length === 0) {
      return NextResponse.json(
        { error: "No data rows found in the uploaded spreadsheet." },
        { status: 400 }
      );
    }

    const confirmedRes = await query<ConfirmedOrderCandidate>(
      `SELECT o."id",
              l."name" AS "leadName",
              l."phone" AS "leadPhone",
              o."productName",
              o."totalAmount",
              o."status",
              o."createdAt",
              o."trackingNumber" AS "existingTrackingNumber"
       FROM "Order" o
       JOIN "Lead" l ON l."id" = o."leadId"
       WHERE o."status" IN ('CONFIRMED', 'DISPATCHED')
       ORDER BY o."createdAt" DESC`
    );

    const results = matchDocketRows(rows, confirmedRes.rows);
    return NextResponse.json({ results });
  }

  // Mode 2: Apply confirmed Docket IDs to CONFIRMED or DISPATCHED orders
  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = applySchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please provide at least one valid order and docket ID." },
      { status: 400 }
    );
  }

  const now = new Date();
  const updatedCount = await withTransaction(async (tx) => {
    let count = 0;
    for (const item of parsed.data.updates) {
      const res = await tx.query(
        `UPDATE "Order"
         SET "trackingNumber" = $1,
             "updatedAt" = $2
         WHERE "id" = $3 AND "status" IN ('CONFIRMED', 'DISPATCHED')`,
        [item.docketId.trim(), now, item.orderId]
      );
      count += res.rowCount ?? 0;
    }
    return count;
  });

  emitRealtimeEvent("orders", "dockets_uploaded");
  return NextResponse.json({ updatedCount });
}
