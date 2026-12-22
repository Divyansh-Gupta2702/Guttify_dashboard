import { NextResponse } from "next/server";
import {
  extractPrivateIpFromHostHeader,
  getClientIpFromRequest,
  getServerPrivateIps,
  isPrivateLanIp,
  isPrivateOrLoopbackIp,
  isRunningInDockerContainer,
} from "@/lib/ip";
import { queryOne } from "@/lib/db";
import { checkRateLimit } from "@/lib/rate-limit";

export async function GET(request: Request) {
  const ip = getClientIpFromRequest(request);
  const limit = checkRateLimit(`my-ip:${ip}`, 60, 60 * 1000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many requests" },
      { status: 429 }
    );
  }
  const existingUser = await queryOne<{
    name: string;
    approvalStatus: string;
  }>(
    `SELECT "name", "approvalStatus" FROM "User" WHERE "registeredIp" = $1`,
    [ip]
  );

  const serverPrivateIps = getServerPrivateIps();
  const hostIp = extractPrivateIpFromHostHeader(
    request.headers.get("x-forwarded-host") || request.headers.get("host")
  );
  if (hostIp && !serverPrivateIps.includes(hostIp)) {
    serverPrivateIps.unshift(hostIp);
  }

  return NextResponse.json({
    ip,
    isPrivateLan: isPrivateLanIp(ip),
    isPrivateOrLoopback: isPrivateOrLoopbackIp(ip),
    serverPrivateIps,
    inDockerContainer: isRunningInDockerContainer(),
    hasAccount: Boolean(existingUser),
    existingAccount: existingUser ?? null,
  });
}
