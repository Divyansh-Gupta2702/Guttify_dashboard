import { NextResponse } from "next/server";
import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    await query("SELECT 1");
    return NextResponse.json({
      status: "ok",
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    console.error("Healthcheck failed:", error);
    return NextResponse.json(
      {
        status: "error",
        error: "Database connectivity check failed",
      },
      { status: 503 }
    );
  }
}
