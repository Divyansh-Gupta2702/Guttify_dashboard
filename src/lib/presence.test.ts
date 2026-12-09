import { describe, expect, it, vi } from "vitest";
import type { DbClient } from "./db";
import {
  expireOfflineAgents,
  isAgentOnline,
  OFFLINE_TIMEOUT_MS,
} from "./presence";

describe("presence helpers", () => {
  it("evaluates agent online status based on lastSeenAt timeout", () => {
    const now = 1_700_000_000_000;
    expect(isAgentOnline(null, now)).toBe(false);
    expect(isAgentOnline(undefined, now)).toBe(false);
    expect(isAgentOnline(new Date(now - 10_000), now)).toBe(true);
    expect(isAgentOnline(new Date(now - OFFLINE_TIMEOUT_MS), now)).toBe(true);
    expect(isAgentOnline(new Date(now - OFFLINE_TIMEOUT_MS - 1), now)).toBe(
      false
    );
  });

  it("expires active agents whose heartbeat is missing or stale", async () => {
    const queryFn = vi.fn().mockResolvedValue({ rowCount: 2 });
    const mockDb = {
      query: queryFn,
    } as unknown as DbClient;

    const count = await expireOfflineAgents(mockDb);
    expect(count).toBe(2);
    expect(queryFn).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE "User"'),
      [expect.any(Date)]
    );
  });
});
