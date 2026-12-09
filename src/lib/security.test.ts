import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, timingSafeEqualStrings } from "./crypto";
import { checkRateLimit } from "./rate-limit";

describe("crypto helpers", () => {
  it("encrypts and decrypts secrets round-trip and passes legacy plaintext through", () => {
    const encrypted = encryptSecret("my-app-password-123");
    expect(encrypted.startsWith("enc:v1:")).toBe(true);
    expect(encrypted).not.toContain("my-app-password-123");
    expect(decryptSecret(encrypted)).toBe("my-app-password-123");
    expect(decryptSecret("legacy-plain")).toBe("legacy-plain");
    expect(decryptSecret(null)).toBeNull();
  });

  it("compares strings in constant time", () => {
    expect(timingSafeEqualStrings("abc123", "abc123")).toBe(true);
    expect(timingSafeEqualStrings("abc123", "abc124")).toBe(false);
    expect(timingSafeEqualStrings("short", "much-longer")).toBe(false);
  });
});

describe("rate-limit helper", () => {
  it("enforces maxRequests within a window", () => {
    const key = `test-rl-${Date.now()}`;
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    const blocked = checkRateLimit(key, 2, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });
});
