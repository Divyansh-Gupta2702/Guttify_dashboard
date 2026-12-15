import { describe, expect, it, vi } from "vitest";
import { emitRealtimeEvent, subscribeRealtimeEvents } from "./events";

describe("realtime events bus", () => {
  it("delivers emitted events to active subscribers and stops after unsubscribe", () => {
    const listener = vi.fn();
    const unsubscribe = subscribeRealtimeEvents(listener);

    emitRealtimeEvent("orders", "dispatched");
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(
      expect.objectContaining({
        topic: "orders",
        action: "dispatched",
        timestamp: expect.any(String),
      })
    );

    unsubscribe();
    emitRealtimeEvent("leads", "updated");
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
