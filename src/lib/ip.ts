import fs from "node:fs";
import os from "node:os";

export function normalizeIp(raw: string | null | undefined): string {
  if (!raw) return "127.0.0.1";
  const first = raw.split(",")[0]?.trim() || "";
  if (!first) return "127.0.0.1";
  if (first === "::1" || first === "0:0:0:0:0:0:0:1") return "127.0.0.1";
  if (first.startsWith("::ffff:")) return first.slice(7);
  return first;
}

export function isPrivateLanIp(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b] = parts;
  if (a === 10) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  return false;
}

export function isLoopbackIp(ip: string): boolean {
  return ip === "127.0.0.1" || ip.startsWith("127.");
}

export function isPrivateOrLoopbackIp(ip: string): boolean {
  return isPrivateLanIp(ip) || isLoopbackIp(ip);
}

function parseIpList(raw: string | null): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const normalized = normalizeIp(part);
    if (normalized && !out.includes(normalized)) {
      out.push(normalized);
    }
  }
  return out;
}

export function isTrustedProxyIp(ip: string): boolean {
  if (isLoopbackIp(ip)) return true;
  const configured = (process.env.TRUSTED_PROXY_IPS || "")
    .split(",")
    .map((s) => normalizeIp(s.trim()))
    .filter(Boolean);
  if (configured.includes(ip)) return true;

  if (isRunningInDockerContainer()) {
    const parts = ip.split(".").map(Number);
    if (parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) {
      return true;
    }
  }
  return false;
}

/**
 * Extracts the client IP from incoming request headers.
 * Only trusts `x-forwarded-for` / `x-real-ip` when `x-socket-ip` is absent
 * (unit tests) or comes from a trusted reverse proxy (e.g. Nginx/Caddy on 127.0.0.1).
 */
export function getClientIpFromRequest(request: Request): string {
  const socket = parseIpList(request.headers.get("x-socket-ip"));
  const socketIp = socket[0];

  if (socketIp && !isTrustedProxyIp(socketIp)) {
    return socketIp;
  }

  // Nginx overwrites X-Real-IP with its socket peer address. Prefer that
  // single trusted value so a local reverse proxy does not make every visitor
  // appear to come from 127.0.0.1, and so client-supplied X-Forwarded-For
  // entries cannot override it.
  const realIp = parseIpList(request.headers.get("x-real-ip"))[0];
  if (realIp && !isLoopbackIp(realIp)) return realIp;

  const forwarded = parseIpList(request.headers.get("x-forwarded-for"));

  const forwardedLan = forwarded.find((ip) => isPrivateLanIp(ip));
  if (forwardedLan) return forwardedLan;

  if (isRunningInDockerContainer()) {
    const forwardedLoopback = forwarded.find((ip) => isLoopbackIp(ip));
    if (forwardedLoopback) return forwardedLoopback;
  }

  const socketLan = socket.find((ip) => isPrivateLanIp(ip));
  if (socketLan) return socketLan;

  const candidates = [...forwarded, ...socket];
  const remote = candidates.find((ip) => !isLoopbackIp(ip));
  if (remote) return remote;

  return candidates.find((ip) => isLoopbackIp(ip)) ?? "127.0.0.1";
}

export function isHttpsRequest(request: Request): boolean {
  if (request.url.startsWith("https://")) return true;
  const socketIp = normalizeIp(request.headers.get("x-socket-ip"));
  if (!request.headers.get("x-socket-ip") || isTrustedProxyIp(socketIp)) {
    return request.headers.get("x-forwarded-proto") === "https";
  }
  return false;
}

export function getPublicOriginFromRequest(request: Request): string {
  const configuredOrigin = process.env.APP_URL?.trim();
  if (configuredOrigin) {
    return configuredOrigin.replace(/\/+$/, "");
  }

  const rawSocket = request.headers.get("x-socket-ip");
  const trusted = !rawSocket || isTrustedProxyIp(normalizeIp(rawSocket));
  const proto =
    trusted && request.headers.get("x-forwarded-proto") === "https"
      ? "https"
      : request.url.startsWith("https://")
      ? "https"
      : "http";

  const forwardedHost = trusted
    ? request.headers.get("x-forwarded-host")?.split(",")[0]?.trim()
    : null;
  const host = forwardedHost || request.headers.get("host")?.split(",")[0]?.trim();

  if (host && /^[a-zA-Z0-9._:-]+$/.test(host)) {
    return `${proto}://${host}`;
  }

  return new URL(request.url).origin;
}

export function isRunningInDockerContainer(): boolean {
  try {
    return fs.existsSync("/.dockerenv");
  } catch {
    return false;
  }
}

export function extractPrivateIpFromHostHeader(
  hostHeader: string | null | undefined
): string | null {
  if (!hostHeader) return null;
  const first = hostHeader.split(",")[0]?.trim() || "";
  if (!first || first.startsWith("[")) return null;
  const hostname = first.split(":")[0]?.trim() || "";
  const normalized = normalizeIp(hostname);
  return isPrivateLanIp(normalized) ? normalized : null;
}

/**
 * Lists the host machine's private LAN IPv4 addresses, prioritizing physical
 * Wi-Fi / Ethernet adapters over virtual adapters (WSL, Hyper-V, Docker, VMware).
 * Honors HOST_LAN_IP when set (useful inside bridged Docker containers).
 */
export function getServerPrivateIps(): string[] {
  const configured = (process.env.HOST_LAN_IP || "")
    .split(",")
    .map((v) => normalizeIp(v))
    .filter((v) => isPrivateLanIp(v));
  if (configured.length > 0) {
    return Array.from(new Set(configured));
  }

  const nets = os.networkInterfaces();
  const inDocker = isRunningInDockerContainer();
  const ifaceNames = Object.keys(nets);
  const looksLikeBridgeContainer =
    inDocker &&
    !nets.docker0 &&
    ifaceNames.every((name) => name === "lo" || name.startsWith("eth"));

  const entries: Array<{ address: string; isVirtual: boolean }> = [];

  for (const [ifaceName, list] of Object.entries(nets)) {
    if (!list) continue;
    const lowerName = ifaceName.toLowerCase();
    const isVirtual =
      lowerName.includes("vethernet") ||
      lowerName.includes("wsl") ||
      lowerName.includes("hyper-v") ||
      lowerName.includes("docker") ||
      lowerName.includes("vmware") ||
      lowerName.includes("virtualbox");

    for (const addr of list) {
      if (addr.family === "IPv4" && !addr.internal && isPrivateLanIp(addr.address)) {
        // Inside a bridged Docker container, eth0 holds the unreachable 172.16-31.x.x container IP.
        const parts = addr.address.split(".").map(Number);
        const isDockerBridgeSubnet = parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31;
        if (looksLikeBridgeContainer && isDockerBridgeSubnet) {
          continue;
        }
        entries.push({ address: addr.address, isVirtual });
      }
    }
  }

  entries.sort((a, b) => Number(a.isVirtual) - Number(b.isVirtual));
  return entries.map((e) => e.address);
}
