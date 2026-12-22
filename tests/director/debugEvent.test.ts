import { describe, expect, it } from "vitest";
import { Director, type DirectorEvent } from "../../src/director/director";
import { FakeBackend } from "../../src/director/fakeBackend";
import { InProcessEngineClient } from "../../src/director/inProcessEngineClient";
import { InMemoryMemoryStore, InMemoryPieceStore } from "../../src/director/stores";
import { FakeClock } from "../../src/director/clock";
import { DEFAULT_SETTINGS } from "../../src/shared/types";
import { happyTurns } from "./fixtures";

describe("debug event", () => {
  it("emits exactly one debug event per completed round, matching progress rounds", async () => {
    const clock = new FakeClock();
    const backend = new FakeBackend(happyTurns().map((turn) => ({ turn })), { clock });
    const director = new Director({
      engine: new InProcessEngineClient(), backend, store: new InMemoryPieceStore(), memory: new InMemoryMemoryStore(), clock,
    });
    const handle = director.start({ prompt: "a lighthouse at dusk", settings: { ...DEFAULT_SETTINGS, seed: 7 } });
    const events: DirectorEvent[] = [];
    for (const type of ["debug", "progress"] as const) {
      handle.events.addEventListener(type, (e) => events.push((e as CustomEvent<DirectorEvent>).detail));
    }
    await handle.done;
    const debug = events.filter((e): e is Extract<DirectorEvent, { type: "debug" }> => e.type === "debug");
    const progress = events.filter((e) => e.type === "progress");
    expect(debug.length).toBeGreaterThan(0);
    expect(debug.map((d) => d.round)).toEqual(progress.map((p) => (p as { round: number }).round));
    expect(new Set(debug.map((d) => d.round)).size).toBe(debug.length);
    for (const d of debug) {
      expect(d.aiMs).toBeGreaterThanOrEqual(0);
      expect(d.engineMs).toBeGreaterThanOrEqual(0);
      expect(Number.isFinite(d.aiMs + d.engineMs)).toBe(true);
      expect(d.usage.inputTokens).toBeGreaterThanOrEqual(0);
      expect(d.usage.outputTokens).toBeGreaterThanOrEqual(0);
    }
    expect(debug.some((d) => d.engineMs > 0 || d.usage.inputTokens + d.usage.outputTokens > 0)).toBe(true);
  });
});
