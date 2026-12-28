import { describe, expect, it } from "vitest";
import {
  buildLocalDateTime,
  parseLocalDateTimeParts,
  todayLocalDate,
} from "./callback-time";

describe("callback-time helpers", () => {
  it("parses 24-hour local datetime strings into 12-hour AM/PM parts", () => {
    expect(parseLocalDateTimeParts("2026-12-28T00:15")).toEqual({
      date: "2026-12-28",
      hour12: "12",
      minute: "15",
      period: "AM",
    });
    expect(parseLocalDateTimeParts("2026-12-28T05:30")).toEqual({
      date: "2026-12-28",
      hour12: "05",
      minute: "30",
      period: "AM",
    });
    expect(parseLocalDateTimeParts("2026-12-28T12:00")).toEqual({
      date: "2026-12-28",
      hour12: "12",
      minute: "00",
      period: "PM",
    });
    expect(parseLocalDateTimeParts("2026-12-28T17:45")).toEqual({
      date: "2026-12-28",
      hour12: "05",
      minute: "45",
      period: "PM",
    });
  });

  it("builds 24-hour local datetime strings from 12-hour AM/PM parts", () => {
    expect(
      buildLocalDateTime({
        date: "2026-12-28",
        hour12: "12",
        minute: "00",
        period: "AM",
      })
    ).toBe("2026-12-28T00:00");
    expect(
      buildLocalDateTime({
        date: "2026-12-28",
        hour12: "12",
        minute: "30",
        period: "PM",
      })
    ).toBe("2026-12-28T12:30");
    expect(
      buildLocalDateTime({
        date: "2026-12-28",
        hour12: "05",
        minute: "30",
        period: "PM",
      })
    ).toBe("2026-12-28T17:30");
    expect(
      buildLocalDateTime({
        date: "",
        hour12: "05",
        minute: "30",
        period: "PM",
      })
    ).toBe("");
  });

  it("formats local date as YYYY-MM-DD", () => {
    expect(todayLocalDate(new Date(2026, 11, 28, 11, 35))).toBe("2026-12-28");
  });
});
