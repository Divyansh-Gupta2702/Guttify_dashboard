import { NextResponse } from "next/server";
import { getDashboardAnalytics } from "@/lib/analytics";
import { requireSession } from "@/lib/auth";

export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const range = searchParams.get("range") || "all";

  let from: Date | undefined;
  const now = new Date();

  if (range === "today") {
    from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  } else if (range === "7d") {
    from = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  } else if (range === "30d") {
    from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  }

  const analytics = await getDashboardAnalytics({ from });

  if (auth.user.role !== "MANAGER") {
    return NextResponse.json({
      ...analytics,
      agentMetrics: analytics.agentMetrics.map((m) => ({
        ...m,
        email: m.agentId === auth.user.userId ? m.email : "Agent",
      })),
      recentSyncLogs: [],
    });
  }

  return NextResponse.json(analytics);
}
