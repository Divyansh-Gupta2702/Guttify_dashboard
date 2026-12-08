import { describe, expect, it, vi, beforeEach } from "vitest";

const { mockPrisma, mockFetch } = vi.hoisted(() => ({
  mockPrisma: {
    shiprocketConfig: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
    pincodeCache: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
    },
  },
  mockFetch: vi.fn(),
}));

vi.mock("./prisma", () => ({
  prisma: mockPrisma,
}));

vi.stubGlobal("fetch", mockFetch);

import {
  isValidIndianPincodeFormat,
  validatePincodeWithShiprocket,
} from "./shiprocket";

describe("Shiprocket pincode validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.pincodeCache.findUnique.mockResolvedValue(null);
    mockPrisma.pincodeCache.upsert.mockResolvedValue({});
  });

  it("validates 6-digit Indian pincode format", () => {
    expect(isValidIndianPincodeFormat("400050")).toBe(true);
    expect(isValidIndianPincodeFormat("110001")).toBe(true);
    expect(isValidIndianPincodeFormat("012345")).toBe(false);
    expect(isValidIndianPincodeFormat("12345")).toBe(false);
    expect(isValidIndianPincodeFormat("40005A")).toBe(false);
  });

  it("returns configured: false when Shiprocket is not configured", async () => {
    delete process.env.SHIPROCKET_EMAIL;
    delete process.env.SHIPROCKET_PASSWORD;
    mockPrisma.shiprocketConfig.findUnique.mockResolvedValue(null);

    const res = await validatePincodeWithShiprocket("400050");
    expect(res).toMatchObject({
      valid: false,
      configured: false,
      pincode: "400050",
    });
  });

  it("returns cached pincode result without calling Shiprocket API", async () => {
    mockPrisma.shiprocketConfig.findUnique.mockResolvedValue({
      id: 1,
      email: "api@lifechart.in",
      password: "secret",
      pickupPostcode: "110030",
      token: "cached-jwt",
      tokenFetchedAt: new Date(),
    });

    mockPrisma.pincodeCache.findUnique.mockResolvedValue({
      pincode: "400050",
      valid: true,
      city: "Mumbai",
      state: "Maharashtra",
      message: "Valid pincode (Mumbai, Maharashtra)",
      checkedAt: new Date(),
    });

    const res = await validatePincodeWithShiprocket("400050");
    expect(res).toMatchObject({
      valid: true,
      configured: true,
      pincode: "400050",
      city: "Mumbai",
      state: "Maharashtra",
      cached: true,
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("reads Shiprocket credentials from .env and caches JWT token", async () => {
    process.env.SHIPROCKET_EMAIL = "env-api@lifechart.in";
    process.env.SHIPROCKET_PASSWORD = "env-password";
    process.env.SHIPROCKET_PICKUP_POSTCODE = "110001";
    mockPrisma.shiprocketConfig.findUnique.mockResolvedValue(null);
    mockPrisma.shiprocketConfig.upsert.mockResolvedValue({});

    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ token: "fresh-env-jwt" }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: 200,
          data: {
            available_courier_companies: [{ city: "Delhi", state: "Delhi" }],
          },
        }),
      });

    const res = await validatePincodeWithShiprocket("110001");
    expect(res).toEqual({
      valid: true,
      configured: true,
      pincode: "110001",
      city: "Delhi",
      state: "Delhi",
      message: "Valid pincode (Delhi, Delhi)",
    });

    delete process.env.SHIPROCKET_EMAIL;
    delete process.env.SHIPROCKET_PASSWORD;
    delete process.env.SHIPROCKET_PICKUP_POSTCODE;
  });

  it("validates pincode via Shiprocket without returning COD/prepaid fields", async () => {
    mockPrisma.shiprocketConfig.findUnique.mockResolvedValue({
      id: 1,
      email: "api@lifechart.in",
      password: "secret",
      pickupPostcode: "110030",
      token: "cached-jwt",
      tokenFetchedAt: new Date(),
    });

    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 200,
        data: {
          available_courier_companies: [
            { city: "Mumbai", state: "Maharashtra", cod: 1, rate: 65 },
          ],
        },
      }),
    });

    const res = await validatePincodeWithShiprocket("400050");
    expect(res).toEqual({
      valid: true,
      configured: true,
      pincode: "400050",
      city: "Mumbai",
      state: "Maharashtra",
      message: "Valid pincode (Mumbai, Maharashtra)",
    });
  });

  it("marks pincode invalid when Shiprocket returns no matching couriers", async () => {
    mockPrisma.shiprocketConfig.findUnique.mockResolvedValue({
      id: 1,
      email: "api@lifechart.in",
      password: "secret",
      pickupPostcode: "110030",
      token: "cached-jwt",
      tokenFetchedAt: new Date(),
    });

    mockFetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        status: 200,
        data: { available_courier_companies: [] },
      }),
    });

    const res = await validatePincodeWithShiprocket("999999");
    expect(res.valid).toBe(false);
    expect(res.configured).toBe(true);
  });
});
