import { describe, expect, it } from "vitest";
import { searchIndianCities, searchIndianStates } from "./india-locations";

describe("India location search", () => {
  it("matches cities by prefix, substring, or alias and returns state", () => {
    const mumbai = searchIndianCities("mum");
    expect(mumbai[0]).toMatchObject({ city: "Mumbai", state: "Maharashtra" });

    const bangalore = searchIndianCities("bangalore");
    expect(bangalore[0]).toMatchObject({
      city: "Bengaluru",
      state: "Karnataka",
    });
  });

  it("matches states by prefix and substring", () => {
    const mah = searchIndianStates("mah");
    expect(mah[0]).toBe("Maharashtra");
  });
});
