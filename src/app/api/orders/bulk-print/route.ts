import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { query } from "@/lib/db";
import { getDayBoundsUtc } from "@/lib/order-export";

function safeTimezone(tz?: string | null): string {
  const candidate = (tz || "Asia/Kolkata").trim();
  try {
    Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return candidate;
  } catch {
    return "Asia/Kolkata";
  }
}

function getTodayInTimezone(tz: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  const m = parts.find((p) => p.type === "month")?.value ?? "01";
  const d = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${y}-${m}-${d}`;
}

export async function GET(request: Request) {
  const auth = await requireSession([
    "ADMIN",
    "TEAM_LEAD",
    "CONFIRMATION_EXECUTIVE",
    "DISPATCH_EXECUTIVE",
    "LOGISTICS_EXECUTIVE",
  ]);
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const tz = safeTimezone(searchParams.get("tz"));
  const rawDate = searchParams.get("date");
  const date =
    rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
      ? rawDate
      : getTodayInTimezone(tz);

  const { startIso, endIso } = getDayBoundsUtc(date, tz);

  try {
    const res = await query(
      `SELECT o.*,
              l."name" AS "lead_name",
              l."phone" AS "lead_phone",
              l."city" AS "lead_city",
              COALESCE(
                (SELECT json_agg(oi.*) FROM "OrderItem" oi WHERE oi."orderId" = o."id"),
                '[]'::json
              ) AS "items"
       FROM "Order" o
       LEFT JOIN "Lead" l ON l."id" = o."leadId"
       WHERE o."status" IN ('CONFIRMED', 'DISPATCHED')
         AND (
           (o."confirmedAt" >= $1::timestamptz AND o."confirmedAt" < $2::timestamptz)
           OR (o."dispatchedAt" >= $1::timestamptz AND o."dispatchedAt" < $2::timestamptz)
           OR (
             o."confirmedAt" IS NULL
             AND o."dispatchedAt" IS NULL
             AND o."createdAt" >= $1::timestamptz
             AND o."createdAt" < $2::timestamptz
           )
         )
       ORDER BY COALESCE(o."confirmedAt", o."dispatchedAt", o."createdAt") ASC`,
      [startIso, endIso]
    );

    const orders = res.rows.map((row) => {
      const { lead_name, lead_phone, lead_city, ...orderFields } = row as Record<
        string,
        unknown
      >;
      return {
        ...orderFields,
        lead: {
          name: lead_name ?? "",
          phone: lead_phone ?? "",
          city: lead_city ?? "",
        },
      };
    });

    return NextResponse.json({
      date,
      count: orders.length,
      orders,
    });
  } catch (error) {
    console.error("Bulk print query failed:", error);
    return NextResponse.json(
      { error: "Failed to load orders for bulk print." },
      { status: 500 }
    );
  }
}
