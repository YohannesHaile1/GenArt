// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { defaultPieceLocks, heartbeatLocks, HEARTBEAT_MS, lockName, STALE_MS, webLocks } from "../../src/storage/pieceLock";
import { FakeLockManager } from "./fakeLocks";

const tick = () => new Promise((r) => setTimeout(r, 0));

afterEach(() => {
  localStorage.clear();
  delete (navigator as { locks?: unknown }).locks;
});

describe("webLocks", () => {
  it("hold takes an exclusive lock named after the piece until release", async () => {
    const lm = new FakeLockManager();
    const a = webLocks(lm);
    const release = await a.hold("p1");
    expect((await lm.query()).held.map((l) => l.name)).toEqual([lockName("p1")]);
    expect([...(await webLocks(lm).alive(["p1", "p2"]))]).toEqual(["p1"]);
    release();
    await tick();
    expect((await webLocks(lm).alive(["p1"])).size).toBe(0);
  });

  it("a tab going away frees its locks", async () => {
    const lm = new FakeLockManager();
    await webLocks(lm).hold("p1");
    lm.dropAll();
    await tick();
    expect((await webLocks(lm).alive(["p1"])).size).toBe(0);
  });
});

describe("heartbeatLocks (fallback without navigator.locks)", () => {
  it("a fresh heartbeat is alive; a stale one is not; release clears it", async () => {
    let now = 1_000_000;
    const painting = heartbeatLocks(localStorage, { now: () => now });
    const other = heartbeatLocks(localStorage, { now: () => now });
    const release = await painting.hold("p1");
    expect([...(await other.alive(["p1", "p2"]))]).toEqual(["p1"]);
    now += STALE_MS - 1;
    expect((await other.alive(["p1"])).size).toBe(1);
    now += 2; // the painting tab stopped beating (closed)
    expect((await other.alive(["p1"])).size).toBe(0);
    release();
    expect(localStorage.length).toBe(0);
  });

  it("keeps beating while held", async () => {
    let now = 0;
    const l = heartbeatLocks(localStorage, { now: () => now });
    const { vi } = await import("vitest");
    vi.useFakeTimers();
    try {
      const release = await l.hold("p1");
      for (let i = 0; i < 10; i++) {
        now += HEARTBEAT_MS;
        vi.advanceTimersByTime(HEARTBEAT_MS);
      }
      expect((await l.alive(["p1"])).size).toBe(1);
      release();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("defaultPieceLocks", () => {
  it("uses navigator.locks when present", async () => {
    const lm = new FakeLockManager();
    Object.defineProperty(navigator, "locks", { value: lm, configurable: true });
    await defaultPieceLocks().hold("p1");
    expect((await lm.query()).held).toHaveLength(1);
  });

  it("falls back to the localStorage heartbeat without navigator.locks", async () => {
    const release = await defaultPieceLocks().hold("p1");
    expect(localStorage.getItem("genart-piece-alive/p1")).not.toBeNull();
    release();
  });
});
