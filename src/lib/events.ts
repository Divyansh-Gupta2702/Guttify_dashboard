import { EventEmitter } from "node:events";

export type RealtimeTopic =
  | "leads"
  | "orders"
  | "agents"
  | "products"
  | "settings";

export interface RealtimeEvent {
  topic: RealtimeTopic;
  action: string;
  timestamp: string;
}

const EVENT_NAME = "guttify:realtime";

declare global {
  var __guttifyEventBus: EventEmitter | undefined;
}

function getEventBus(): EventEmitter {
  if (!globalThis.__guttifyEventBus) {
    const emitter = new EventEmitter();
    emitter.setMaxListeners(0);
    globalThis.__guttifyEventBus = emitter;
  }
  return globalThis.__guttifyEventBus;
}

export function emitRealtimeEvent(
  topic: RealtimeTopic,
  action = "updated"
): void {
  const payload: RealtimeEvent = {
    topic,
    action,
    timestamp: new Date().toISOString(),
  };
  getEventBus().emit(EVENT_NAME, payload);
}

export function subscribeRealtimeEvents(
  listener: (event: RealtimeEvent) => void
): () => void {
  const bus = getEventBus();
  bus.on(EVENT_NAME, listener);
  return () => {
    bus.off(EVENT_NAME, listener);
  };
}
