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

/**
 * Extracts all candidate IPs from headers and prefers private RFC 1918 LAN IPs
 * (192.168.x.x, 10.x.x.x, 172.16-31.x.x) over public IPs, falling back to loopback.
 */
export function getClientIpFromRequest(request: Request): string {
  const rawValues = [
    request.headers.get("x-socket-ip"),
    request.headers.get("x-real-ip"),
    request.headers.get("x-forwarded-for"),
  ];

  const candidates: string[] = [];
  for (const val of rawValues) {
    if (!val) continue;
    for (const part of val.split(",")) {
      const normalized = normalizeIp(part);
      if (normalized && !candidates.includes(normalized)) {
        candidates.push(normalized);
      }
    }
  }

  const privateLan = candidates.find((ip) => isPrivateLanIp(ip));
  if (privateLan) return privateLan;

  const loopback = candidates.find((ip) => isLoopbackIp(ip));
  if (loopback) return loopback;

  return candidates[0] ?? "127.0.0.1";
}

/**
 * Lists the host machine's private LAN IPv4 addresses, prioritizing physical
 * Wi-Fi / Ethernet adapters over virtual adapters (WSL, Hyper-V, Docker, VMware).
 */
export function getServerPrivateIps(): string[] {
  const nets = os.networkInterfaces();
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
        entries.push({ address: addr.address, isVirtual });
      }
    }
  }

  entries.sort((a, b) => Number(a.isVirtual) - Number(b.isVirtual));
  return entries.map((e) => e.address);
}
