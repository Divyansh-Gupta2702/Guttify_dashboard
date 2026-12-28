"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { BellRing, ExternalLink, Phone, X } from "lucide-react";
import { formatCallbackTime12h } from "@/lib/callback-time";
import { useRealtimeEvents } from "@/lib/use-realtime-events";
import type { ClientUser } from "./AppShell";

interface ScheduledCallbackLead {
  id: string;
  name: string;
  phone: string;
  status: string;
  callbackAt: string | null;
}

const DISMISSED_STORAGE_KEY = "guttify_dismissed_callbacks";

function loadDismissedKeys(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.sessionStorage.getItem(DISMISSED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function saveDismissedKeys(keys: Set<string>) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(
      DISMISSED_STORAGE_KEY,
      JSON.stringify(Array.from(keys).slice(-200))
    );
  } catch {
    // Ignore storage quota errors
  }
}

function playReminderChime() {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const notes = [880, 1174.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.12, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.14 + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.26);
    });
  } catch {
    // Ignore if audio context is blocked before user interaction
  }
}

function callbackKey(lead: ScheduledCallbackLead): string {
  return `${lead.id}:${lead.callbackAt ?? ""}`;
}

export function CallbackReminderWatcher({ user }: { user: ClientUser }) {
  const router = useRouter();
  const pathname = usePathname();
  const [scheduled, setScheduled] = useState<ScheduledCallbackLead[]>([]);
  const [dueReminders, setDueReminders] = useState<ScheduledCallbackLead[]>([]);
  const alertedKeysRef = useRef<Set<string>>(new Set());
  const dismissedKeysRef = useRef<Set<string>>(loadDismissedKeys());

  const enabled =
    user.role === "AGENT" || user.role === "ADMIN" || user.role === "TEAM_LEAD";

  const fetchScheduled = useCallback(async () => {
    if (!enabled) return;
    try {
      const params = new URLSearchParams({
        status: "CALLBACK_SCHEDULED",
        pageSize: "100",
        agentId: user.userId,
      });
      const res = await fetch(`/api/leads?${params.toString()}`);
      if (!res.ok) return;
      const json = await res.json();
      const leads: ScheduledCallbackLead[] = (json.leads ?? []).filter(
        (l: ScheduledCallbackLead) =>
          l.status === "CALLBACK_SCHEDULED" && Boolean(l.callbackAt)
      );
      setScheduled(leads);
    } catch {
      // Ignore transient network errors
    }
  }, [enabled, user.userId]);

  useEffect(() => {
    if (!enabled) return;
    void fetchScheduled();
    const pollId = window.setInterval(fetchScheduled, 20_000);
    return () => window.clearInterval(pollId);
  }, [enabled, fetchScheduled]);

  useRealtimeEvents(["leads"], () => {
    void fetchScheduled();
  });

  useEffect(() => {
    if (!enabled) return;

    const evaluateDue = () => {
      const nowMs = Date.now();
      const due = scheduled.filter((lead) => {
        if (!lead.callbackAt) return false;
        const cbMs = new Date(lead.callbackAt).getTime();
        if (Number.isNaN(cbMs) || cbMs > nowMs) return false;
        return !dismissedKeysRef.current.has(callbackKey(lead));
      });

      setDueReminders(due);

      let hasNewAlert = false;
      for (const lead of due) {
        const key = callbackKey(lead);
        if (alertedKeysRef.current.has(key)) continue;
        alertedKeysRef.current.add(key);
        hasNewAlert = true;

        if (
          typeof Notification !== "undefined" &&
          Notification.permission === "granted"
        ) {
          try {
            const notif = new Notification(`Callback Due: ${lead.name}`, {
              body: `${lead.phone} • Scheduled for ${formatCallbackTime12h(
                lead.callbackAt!
              )}`,
              tag: key,
            });
            notif.onclick = () => {
              window.focus();
              if (pathname === "/leads") {
                window.dispatchEvent(
                  new CustomEvent("guttify:open-lead", {
                    detail: { leadId: lead.id },
                  })
                );
              } else {
                router.push(`/leads?openLead=${encodeURIComponent(lead.id)}`);
              }
              notif.close();
            };
          } catch {
            // Ignore browser notification errors
          }
        }
      }

      if (hasNewAlert) {
        playReminderChime();
      }
    };

    evaluateDue();
    const checkId = window.setInterval(evaluateDue, 5_000);
    return () => window.clearInterval(checkId);
  }, [enabled, scheduled, pathname, router]);

  function dismissReminder(lead: ScheduledCallbackLead) {
    const key = callbackKey(lead);
    dismissedKeysRef.current.add(key);
    saveDismissedKeys(dismissedKeysRef.current);
    setDueReminders((prev) => prev.filter((item) => callbackKey(item) !== key));
  }

  function handleOpenLead(lead: ScheduledCallbackLead) {
    dismissReminder(lead);
    if (pathname === "/leads") {
      window.dispatchEvent(
        new CustomEvent("guttify:open-lead", { detail: { leadId: lead.id } })
      );
    } else {
      router.push(`/leads?openLead=${encodeURIComponent(lead.id)}`);
    }
  }

  if (!enabled || dueReminders.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2.5"
    >
      {dueReminders.map((lead) => (
        <div
          key={callbackKey(lead)}
          className="rounded-xl border border-purple-300 bg-white p-4 shadow-lg ring-1 ring-purple-200"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 text-purple-700">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-purple-100">
                <BellRing className="h-4 w-4 animate-pulse" />
              </div>
              <div>
                <div className="text-xs font-bold uppercase tracking-wide text-purple-800">
                  Callback Reminder
                </div>
                <div className="text-[11px] font-medium text-purple-600">
                  {lead.callbackAt
                    ? formatCallbackTime12h(lead.callbackAt)
                    : "Due now"}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => dismissReminder(lead)}
              aria-label="Dismiss callback reminder"
              className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-slate-900">
                {lead.name}
              </div>
              <a
                href={`tel:${lead.phone}`}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline"
              >
                <Phone className="h-3 w-3" />
                {lead.phone}
              </a>
            </div>
            <button
              type="button"
              onClick={() => handleOpenLead(lead)}
              className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-purple-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-purple-700"
            >
              Open Lead
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
