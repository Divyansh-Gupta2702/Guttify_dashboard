"use client";

import React from "react";
import { DatePicker } from "./DatePicker";
import {
  buildLocalDateTime,
  type Meridiem,
  parseLocalDateTimeParts,
  todayLocalDate,
} from "@/lib/callback-time";

const HOURS_12 = Array.from({ length: 12 }, (_, i) =>
  String(i + 1).padStart(2, "0")
);
const MINUTES = Array.from({ length: 60 }, (_, i) =>
  String(i).padStart(2, "0")
);

export function CallbackDateTimePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (next: string) => void;
}) {
  const parts = parseLocalDateTimeParts(value);

  function updateParts(
    patch: Partial<{
      date: string;
      hour12: string;
      minute: string;
      period: Meridiem;
    }>
  ) {
    const nextDate =
      patch.date !== undefined ? patch.date : parts.date || todayLocalDate();
    if (!nextDate) {
      onChange("");
      return;
    }
    onChange(
      buildLocalDateTime({
        date: nextDate,
        hour12: patch.hour12 ?? parts.hour12,
        minute: patch.minute ?? parts.minute,
        period: patch.period ?? parts.period,
      })
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <DatePicker
        value={parts.date}
        onChange={(nextDate) => updateParts({ date: nextDate })}
        placeholder="Select date"
        clearable
        ariaLabel="Callback date"
      />

      <div className="inline-flex items-center gap-1 rounded-lg border border-purple-200 bg-purple-50/40 px-2 py-1">
        <select
          aria-label="Callback hour"
          value={parts.hour12}
          onChange={(e) => updateParts({ hour12: e.target.value })}
          className="bg-transparent py-0.5 text-sm font-medium text-slate-800 outline-none"
        >
          {HOURS_12.map((h) => (
            <option key={h} value={h}>
              {h}
            </option>
          ))}
        </select>
        <span className="text-sm font-semibold text-slate-400">:</span>
        <select
          aria-label="Callback minute"
          value={parts.minute}
          onChange={(e) => updateParts({ minute: e.target.value })}
          className="bg-transparent py-0.5 text-sm font-medium text-slate-800 outline-none"
        >
          {MINUTES.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <div className="ml-1 inline-flex rounded-md border border-purple-200 bg-white p-0.5">
          {(["AM", "PM"] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => updateParts({ period: p })}
              className={`rounded px-2 py-0.5 text-xs font-semibold transition ${
                parts.period === p
                  ? "bg-purple-600 text-white"
                  : "text-slate-600 hover:bg-purple-50"
              }`}
            >
              {p}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
