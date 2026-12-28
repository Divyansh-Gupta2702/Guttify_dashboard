export type Meridiem = "AM" | "PM";

export interface LocalDateTimeParts {
  date: string;
  hour12: string;
  minute: string;
  period: Meridiem;
}

export function todayLocalDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function parseLocalDateTimeParts(value: string): LocalDateTimeParts {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(value.trim());
  if (!match) {
    return {
      date: "",
      hour12: "10",
      minute: "00",
      period: "AM",
    };
  }

  const [, date, hour24Str, minute] = match;
  const hour24 = Number(hour24Str);
  const period: Meridiem = hour24 >= 12 ? "PM" : "AM";
  const hour12Num = hour24 % 12 === 0 ? 12 : hour24 % 12;

  return {
    date,
    hour12: String(hour12Num).padStart(2, "0"),
    minute,
    period,
  };
}

export function buildLocalDateTime(parts: LocalDateTimeParts): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(parts.date)) return "";
  const rawHour = Math.min(12, Math.max(1, Number(parts.hour12) || 12));
  const rawMinute = Math.min(59, Math.max(0, Number(parts.minute) || 0));

  let hour24 = rawHour % 12;
  if (parts.period === "PM") {
    hour24 += 12;
  }

  return `${parts.date}T${String(hour24).padStart(2, "0")}:${String(rawMinute).padStart(2, "0")}`;
}

export function formatCallbackTime12h(value: string | Date): string {
  const dt = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(dt.getTime())) return "";
  return dt.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}
