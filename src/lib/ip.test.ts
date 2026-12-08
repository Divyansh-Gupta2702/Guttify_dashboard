import { describe, expect, it } from "vitest";
import {
  extractPrivateIpFromHostHeader,
  getClientIpFromRequest,
  isPrivateLanIp,
  isPrivateOrLoopbackIp,
  normalizeIp,
} from "./ip";

describe("IP helpers", () => {
  it("normalizes IPv6-mapped IPv4 and loopback addresses", () => {
    expect(normalizeIp("::ffff:192.168.1.42")).toBe("192.168.1.42");
    expect(normalizeIp("::1")).toBe("127.0.0.1");
    expect(normalizeIp("203.0.113.10, 10.0.0.1")).toBe("203.0.113.10");
  });

  it("identifies RFC 1918 private LAN IPs accurately", () => {
    expect(isPrivateLanIp("192.168.1.18")).toBe(true);
    expect(isPrivateLanIp("10.0.0.5")).toBe(true);
    expect(isPrivateLanIp("172.16.5.10")).toBe(true);
    expect(isPrivateLanIp("172.32.0.1")).toBe(false);
    expect(isPrivateLanIp("8.8.8.8")).toBe(false);
    expect(isPrivateLanIp("127.0.0.1")).toBe(false);
    expect(isPrivateOrLoopbackIp("127.0.0.1")).toBe(true);
  });

  it("prefers private LAN IP over public or loopback headers", () => {
    const r1 = new Request("http://localhost:3000", {
      headers: {
        "x-forwarded-for": "203.0.113.99",
        "x-socket-ip": "::ffff:192.168.1.77",
      },
    });
    expect(getClientIpFromRequest(r1)).toBe("192.168.1.77");

    const r2 = new Request("http://localhost:3000", {
      headers: { "x-real-ip": "::ffff:10.10.0.88" },
    });
    expect(getClientIpFromRequest(r2)).toBe("10.10.0.88");

    const r3 = new Request("http://localhost:3000", {
      headers: {
        "x-forwarded-for": "192.168.1.42",
        "x-socket-ip": "::ffff:172.18.0.1",
      },
    });
    expect(getClientIpFromRequest(r3)).toBe("192.168.1.42");
  });

  it("extracts private LAN IP from Host header", () => {
    expect(extractPrivateIpFromHostHeader("192.168.1.50:3000")).toBe(
      "192.168.1.50"
    );
    expect(extractPrivateIpFromHostHeader("localhost:3000")).toBeNull();
    expect(extractPrivateIpFromHostHeader("crm.example.com")).toBeNull();
  });
});
