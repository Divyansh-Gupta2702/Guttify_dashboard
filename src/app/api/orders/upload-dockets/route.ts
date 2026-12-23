import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { handleOrderDispatched } from "@/lib/distribution";
import {
  extractDocketRows,
  matchDocketRows,
  normalizeCourierPartner,
  type ConfirmedOrderCandidate,
} from "@/lib/docket-upload";
import { generateId, query, withTransaction } from "@/lib/db";
import { emitRealtimeEvent } from "@/lib/events";
import { parseJsonBody } from "@/lib/http";

const applySchema = z.object({
  defaultCourier: z.string().trim().max(120).optional(),
  updates: z
    .array(
      z.object({
        orderId: z.string().trim().min(1).max(100),
        docketId: z.string().trim().min(1).max(120),
        courierName: z.string().trim().max(120).optional(),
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
      const workbook = XLSX.read(Buffer.from(arrayBuffer), {
        type: "buffer",
        cellFormula: false,
        cellHTML: false,
        cellStyles: false,
      });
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
         AND (o."trackingNumber" IS NULL OR BTRIM(o."trackingNumber") = '')
       ORDER BY o."createdAt" DESC`
    );

    const results = matchDocketRows(rows, confirmedRes.rows);
    return NextResponse.json({ results });
  }

  // Mode 2: Apply Docket IDs and automatically dispatch as IN_TRANSIT
  const body = await parseJsonBody(request);
  if (body.errorResponse) return body.errorResponse;

  const parsed = applySchema.safeParse(body.data);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Please provide at least one valid order and docket ID." },
      { status: 400 }
    );
  }

  const defaultCourier =
    normalizeCourierPartner(parsed.data.defaultCourier) ?? "Shiprocket";
  const now = new Date();

  const { updatedCount, newlyDispatchedCount, assignedUnassignedCount } =
    await withTransaction(async (tx) => {
      let count = 0;
      let dispatchedTransitions = 0;

      for (const item of parsed.data.updates) {
        const rowCourier = normalizeCourierPartner(item.courierName);
        const res = await tx.query<{ wasConfirmed: boolean }>(
          `WITH prev AS (
             SELECT "id", "status", "courierName"
             FROM "Order"
             WHERE "id" = $1
               AND "status" IN ('CONFIRMED', 'DISPATCHED')
               AND ("trackingNumber" IS NULL OR BTRIM("trackingNumber") = '')
           )
           UPDATE "Order" o
           SET "status" = 'DISPATCHED',
               "shipmentStatus" = 'IN_TRANSIT',
               "trackingNumber" = $2,
               "courierName" = COALESCE($3, prev."courierName", $4),
               "managerId" = COALESCE(o."managerId", $5),
               "confirmedAt" = COALESCE(o."confirmedAt", $6),
               "dispatchedAt" = COALESCE(o."dispatchedAt", $6),
               "updatedAt" = $6
           FROM prev
           WHERE o."id" = prev."id"
           RETURNING (prev."status" = 'CONFIRMED') AS "wasConfirmed"`,
          [
            item.orderId,
            item.docketId.trim(),
            rowCourier,
            defaultCourier,
            auth.user.userId,
            now,
          ]
        );
        if ((res.rowCount ?? 0) > 0) {
          count += res.rowCount ?? 0;
          if (res.rows[0]?.wasConfirmed) {
            dispatchedTransitions += 1;
          }
          await tx.query(
            `INSERT INTO "OrderLog" ("id", "orderId", "actorId", "actorName", "action", "details", "createdAt")
             VALUES ($1, $2, $3, $4, 'DOCKET_UPLOADED', $5, $6)`,
            [
              generateId(),
              item.orderId,
              auth.user.userId,
              auth.user.name,
              `${rowCourier ?? defaultCourier} • AWB: ${item.docketId.trim()}`,
              now,
            ]
          );
        }
      }

      let assignedCount = 0;
      if (dispatchedTransitions > 0) {
        const dist = await handleOrderDispatched(tx);
        assignedCount = dist.assignedCount;
      }

      return {
        updatedCount: count,
        newlyDispatchedCount: dispatchedTransitions,
        assignedUnassignedCount: assignedCount,
      };
    });

  emitRealtimeEvent("orders", "dispatched");
  if (assignedUnassignedCount > 0) {
    emitRealtimeEvent("leads", "distributed");
  }
  return NextResponse.json({
    updatedCount,
    newlyDispatchedCount,
    assignedUnassignedCount,
  });
}
