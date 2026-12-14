import { describe, expect, it, vi, beforeEach } from "vitest";

const { mockQuery, mockQueryOne, mockFetch } = vi.hoisted(() => ({
  mockQuery: vi.fn(),
  mockQueryOne: vi.fn(),
  mockFetch: vi.fn(),
}));

vi.mock("./db", () => ({
  query: mockQuery,
  queryOne: mockQueryOne,
}));

vi.stubGlobal("fetch", mockFetch);

import {
  isValidIndianPincodeFormat,
  validatePincodeWithShiprocket,
} from "./shiprocket";

describe("Shiprocket pincode validation", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockQuery.mockResolvedValue({});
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
    mockQueryOne.mockResolvedValue(null);

    const res = await validatePincodeWithShiprocket("400050");
    expect(res).toMatchObject({
      valid: false,
      configured: false,
      pincode: "400050",
    });
  });

  it("returns cached pincode result without calling Shiprocket API", async () => {
    mockQueryOne
      .mockResolvedValueOnce({
        id: 1,
        email: "api@lifechart.in",
        password: "secret",
        pickupPostcode: "110030",
        token: "cached-jwt",
        tokenFetchedAt: new Date(),
      })
      .mockResolvedValueOnce({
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
    mockQueryOne.mockResolvedValue(null);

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
    expect(res).toMatchObject({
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
    mockQueryOne
      .mockResolvedValueOnce({
        id: 1,
        email: "api@lifechart.in",
        password: "secret",
        pickupPostcode: "110030",
        token: "cached-jwt",
        tokenFetchedAt: new Date(),
      })
      .mockResolvedValueOnce(null);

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
    expect(res).toMatchObject({
      valid: true,
      configured: true,
      pincode: "400050",
      city: "Mumbai",
      state: "Maharashtra",
      message: "Valid pincode (Mumbai, Maharashtra)",
    });
  });

  it("re-verifies via India Post API and caches when Shiprocket returns no matching couriers", async () => {
    mockQueryOne
      .mockResolvedValueOnce({
        id: 1,
        email: "api@lifechart.in",
        password: "secret",
        pickupPostcode: "110030",
        token: "cached-jwt",
        tokenFetchedAt: new Date(),
      })
      .mockResolvedValueOnce(null);

    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: 200,
          data: { available_courier_companies: [] },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [
          {
            Status: "Success",
            PostOffice: [
              {
                Name: "Gurgaon Sector 14",
                DeliveryStatus: "Delivery",
                District: "Gurugram",
                State: "Haryana",
              },
              {
                Name: "Gurgaon Kutchery",
                DeliveryStatus: "Non-Delivery",
                District: "Gurugram",
                State: "Haryana",
              },
            ],
          },
        ],
      });

    const res = await validatePincodeWithShiprocket("122001");
    expect(res).toMatchObject({
      valid: true,
      configured: true,
      pincode: "122001",
      city: "Gurugram",
      state: "Haryana",
      area: "Gurgaon Sector 14",
      areas: ["Gurgaon Sector 14", "Gurgaon Kutchery"],
    });
    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO "PincodeCache"'),
      expect.arrayContaining([
        "122001",
        "Gurugram",
        "Haryana",
        "Gurgaon Sector 14",
      ])
    );
  });

  it("marks pincode invalid when both Shiprocket and India Post fail", async () => {
    mockQueryOne
      .mockResolvedValueOnce({
        id: 1,
        email: "api@lifechart.in",
        password: "secret",
        pickupPostcode: "110030",
        token: "cached-jwt",
        tokenFetchedAt: new Date(),
      })
      .mockResolvedValueOnce(null);

    mockFetch
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          status: 200,
          data: { available_courier_companies: [] },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => [{ Status: "Error", PostOffice: null }],
      });

    const res = await validatePincodeWithShiprocket("999999");
    expect(res.valid).toBe(false);
    expect(res.configured).toBe(true);
  });
});
