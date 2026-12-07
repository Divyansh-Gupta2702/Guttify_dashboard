import { NextResponse } from "next/server";
import {
  getClientIpFromRequest,
  getServerPrivateIps,
  isPrivateLanIp,
  isPrivateOrLoopbackIp,
} from "@/lib/ip";
import { prisma } from "@/lib/prisma";

export async function GET(request: Request) {
  const ip = getClientIpFromRequest(request);
  const existingUser = await prisma.user.findUnique({
    where: { registeredIp: ip },
    select: { name: true, approvalStatus: true },
  });

  return NextResponse.json({
    ip,
    isPrivateLan: isPrivateLanIp(ip),
    isPrivateOrLoopback: isPrivateOrLoopbackIp(ip),
    serverPrivateIps: getServerPrivateIps(),
    existingAccount: existingUser
      ? {
          name: existingUser.name,
          approvalStatus: existingUser.approvalStatus,
        }
      : null,
  });
}
