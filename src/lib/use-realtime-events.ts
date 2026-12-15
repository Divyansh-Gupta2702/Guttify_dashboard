"use client";

import { useEffect, useRef } from "react";
import type { RealtimeEvent, RealtimeTopic } from "@/lib/events";

export function useRealtimeEvents(
  topics: RealtimeTopic[],
  onEvent: (event: RealtimeEvent) => void,
  debounceMs = 250
) {
  const onEventRef = useRef(onEvent);
  onEventRef.current = onEvent;

  const topicsKey = topics.join(",");

  useEffect(() => {
    if (typeof window === "undefined" || typeof EventSource === "undefined") {
      return;
    }

    const allowedTopics = new Set(
      topicsKey.split(",").filter(Boolean) as RealtimeTopic[]
    );
    const source = new EventSource("/api/events");
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastEvent: RealtimeEvent | null = null;

    const handleUpdate = (raw: MessageEvent<string>) => {
      try {
        const parsed = JSON.parse(raw.data) as RealtimeEvent;
        if (!allowedTopics.has(parsed.topic)) return;
        lastEvent = parsed;
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          if (lastEvent) {
            onEventRef.current(lastEvent);
          }
        }, debounceMs);
      } catch {
        // Ignore malformed event payloads
      }
    };

    source.addEventListener("update", handleUpdate as EventListener);

    return () => {
      if (timer) clearTimeout(timer);
      source.removeEventListener("update", handleUpdate as EventListener);
      source.close();
    };
  }, [topicsKey, debounceMs]);
}
