import { NextResponse } from "next/server";
import {
  extractPrivateIpFromHostHeader,
  getClientIpFromRequest,
  getServerPrivateIps,
  isPrivateLanIp,
  isPrivateOrLoopbackIp,
  isRunningInDockerContainer,
} from "@/lib/ip";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const ip = getClientIpFromRequest(request);
  const existingUser = await prisma.user.findUnique({
    where: { registeredIp: ip },
    select: { name: true, approvalStatus: true },
  });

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
    existingAccount: existingUser
      ? {
          name: existingUser.name,
          approvalStatus: existingUser.approvalStatus,
        }
      : null,
  });
}
