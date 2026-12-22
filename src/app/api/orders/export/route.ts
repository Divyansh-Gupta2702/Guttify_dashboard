import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { query } from "@/lib/db";
import {
  createOrdersExcelBuffer,
  getDayBoundsUtc,
  type OrderExportRecord,
  type OrderExportSheetType,
} from "@/lib/order-export";

function safeTimezone(tz?: string | null): string {
  const candidate = (tz || "Asia/Kolkata").trim();
  try {
    Intl.DateTimeFormat(undefined, { timeZone: candidate });
    return candidate;
  } catch {
    return "Asia/Kolkata";
  }
}

function isValidIsoDate(value?: string | null): value is string {
  return Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value));
}

function resolveSheetTypeForRole(
  role: string,
  requestedSection: string | null
): { sheetType?: OrderExportSheetType; errorResponse?: NextResponse } {
  const normalized = requestedSection?.trim().toLowerCase() || null;

  if (role === "CONFIRMATION_EXECUTIVE") {
    if (normalized && normalized !== "confirmation") {
      return {
        errorResponse: NextResponse.json(
          { error: "Access denied: Confirmation Executive can only access the Confirmation sheet." },
          { status: 403 }
        ),
      };
    }
    return { sheetType: "confirmation" };
  }

  if (role === "DISPATCH_EXECUTIVE") {
    if (normalized && normalized !== "dispatch") {
      return {
        errorResponse: NextResponse.json(
          { error: "Access denied: Dispatch Executive can only access the Dispatch sheet." },
          { status: 403 }
        ),
      };
    }
    return { sheetType: "dispatch" };
  }

  if (role === "LOGISTICS_EXECUTIVE") {
    if (normalized && normalized !== "logistics") {
      return {
        errorResponse: NextResponse.json(
          { error: "Access denied: Logistics Executive can only access the Logistics sheet." },
          { status: 403 }
        ),
      };
    }
    return { sheetType: "logistics" };
  }

  // ADMIN and TEAM_LEAD use the single Master sheet with all information
  return { sheetType: "master" };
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
  const status = searchParams.get("status");
  const shipmentStatus = searchParams.get("shipmentStatus");
  const dateParam = searchParams.get("date");
  const section = searchParams.get("section");
  const tz = safeTimezone(searchParams.get("tz"));

  const { sheetType, errorResponse } = resolveSheetTypeForRole(
    auth.user.role,
    section
  );
  if (errorResponse || !sheetType) return errorResponse!;

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (status && status !== "ALL") {
    params.push(status);
    conditions.push(`o."status" = $${params.length}`);
  } else if (sheetType === "logistics") {
    conditions.push(`o."status" = 'DISPATCHED'`);
  }

  if (shipmentStatus && shipmentStatus !== "ALL") {
    params.push(shipmentStatus);
    conditions.push(`o."shipmentStatus" = $${params.length}`);
  }

  if (isValidIsoDate(dateParam)) {
    const { startIso, endIso } = getDayBoundsUtc(dateParam, tz);
    params.push(startIso);
    const startParam = `$${params.length}`;
    params.push(endIso);
    const endParam = `$${params.length}`;
    conditions.push(
      `COALESCE(o."confirmedAt", o."dispatchedAt", o."createdAt") >= ${startParam}::timestamptz AND COALESCE(o."confirmedAt", o."dispatchedAt", o."createdAt") < ${endParam}::timestamptz`
    );
  }

  const whereSql =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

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
     ${whereSql}
     ORDER BY o."createdAt" DESC`,
    params
  );

  const isConfirmationExec = auth.user.role === "CONFIRMATION_EXECUTIVE";

  const orders: OrderExportRecord[] = res.rows.map((row) => {
    const r = row as Record<string, unknown>;
    const rawItems = Array.isArray(r.items) ? r.items : [];
    return {
      id: String(r.id),
      productName: String(r.productName ?? ""),
      quantity: Number(r.quantity ?? 1),
      totalAmount: Number(r.totalAmount ?? 0),
      shippingAddress: String(r.shippingAddress ?? ""),
      shippingArea: (r.shippingArea as string | null) ?? null,
      shippingCity: (r.shippingCity as string | null) ?? null,
      shippingState: (r.shippingState as string | null) ?? null,
      shippingPincode: (r.shippingPincode as string | null) ?? null,
      paymentMethod: (r.paymentMethod as string | null) ?? "COD",
      tokenAmount: Number(r.tokenAmount ?? 0),
      status: String(r.status ?? ""),
      shipmentStatus: (r.shipmentStatus as string | null) ?? null,
      courierName: isConfirmationExec
        ? null
        : ((r.courierName as string | null) ?? null),
      trackingNumber: isConfirmationExec
        ? null
        : ((r.trackingNumber as string | null) ?? null),
      confirmedAt: (r.confirmedAt as Date | string | null) ?? null,
      dispatchedAt: (r.dispatchedAt as Date | string | null) ?? null,
      createdAt: (r.createdAt as Date | string) ?? new Date(),
      lead: {
        name: (r.lead_name as string | null) ?? "",
        phone: (r.lead_phone as string | null) ?? "",
        city: (r.lead_city as string | null) ?? "",
      },
      items: rawItems.map((item) => {
        const it = item as Record<string, unknown>;
        return {
          productName: String(it.productName ?? ""),
          quantity: Number(it.quantity ?? 1),
        };
      }),
    };
  });

  const sheetTitleMap: Record<OrderExportSheetType, string> = {
    confirmation: "Order Confirmation",
    dispatch: "Dispatch",
    logistics: "Logistics",
    master: "Master Orders",
  };

  const buffer = createOrdersExcelBuffer(orders, {
    sheetType,
    sheetName: sheetTitleMap[sheetType],
  });

  const dateStamp = isValidIsoDate(dateParam)
    ? dateParam
    : new Date().toISOString().slice(0, 10);
  const filePrefixMap: Record<OrderExportSheetType, string> = {
    confirmation: "order-confirmation",
    dispatch: "dispatch-orders",
    logistics: "logistics-orders",
    master: "master-orders",
  };
  const filename = `${filePrefixMap[sheetType]}-${dateStamp}.xlsx`;

  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type":
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
