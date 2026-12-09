import { NextResponse } from "next/server";
import { getDashboardAnalytics } from "@/lib/analytics";
import { requireSession } from "@/lib/auth";

export async function GET(request: Request) {
  const auth = await requireSession();
  if (auth.errorResponse) return auth.errorResponse;

  const { searchParams } = new URL(request.url);
  const range = searchParams.get("range") || "today";
  const monthParam = searchParams.get("month");

  let from: Date | undefined;
  let to: Date | undefined;
  const now = new Date();

  if (monthParam && /^\d{4}-\d{2}$/.test(monthParam)) {
    const [y, m] = monthParam.split("-").map(Number);
    from = new Date(y, m - 1, 1);
    to = new Date(y, m, 0, 23, 59, 59, 999);
  } else if (range === "today") {
    from = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  } else if (range === "week" || range === "7d") {
    const day = now.getDay();
    const diffToMonday = day === 0 ? 6 : day - 1;
    from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - diffToMonday);
  } else if (range === "month" || range === "30d") {
    from = new Date(now.getFullYear(), now.getMonth(), 1);
  }

  const analytics = await getDashboardAnalytics({ from, to });

  if (auth.user.role !== "ADMIN" && auth.user.role !== "TEAM_LEAD") {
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
