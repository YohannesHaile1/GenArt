import { describe, expect, it } from "vitest";
import { Director, type DirectorEvent } from "../../src/director/director";
import { FakeBackend, type FakeStep } from "../../src/director/fakeBackend";
import { InProcessEngineClient } from "../../src/director/inProcessEngineClient";
import { InMemoryMemoryStore, InMemoryPieceStore } from "../../src/director/stores";
import { FakeClock } from "../../src/director/clock";
import { DEFAULT_SETTINGS } from "../../src/shared/types";
import { FINISH4, SKY, TERRAIN, t } from "./fixtures";

type Debug = Extract<DirectorEvent, { type: "debug" }>;

const AI_MS = 40;
const RUN_MS = 7;
const SUMMARY_MS = 3;

/** Every turn takes AI_MS of fake time. */
class TimedBackend extends FakeBackend {
  constructor(script: FakeStep[], private readonly fc: FakeClock) { super(script, { clock: fc }); }
  override async turn(...a: Parameters<FakeBackend["turn"]>): ReturnType<FakeBackend["turn"]> {
    this.fc.advance(AI_MS);
    return super.turn(...a);
  }
}

/** Engine calls take fake time: runOps RUN_MS, summary SUMMARY_MS. */
class TimedEngine extends InProcessEngineClient {
  constructor(private readonly fc: FakeClock) { super(); }
  override async runOps(...a: Parameters<InProcessEngineClient["runOps"]>) { this.fc.advance(RUN_MS); return super.runOps(...a); }
  override async summary(...a: Parameters<InProcessEngineClient["summary"]>) { this.fc.advance(SUMMARY_MS); return super.summary(...a); }
}

async function run(steps: FakeStep[]) {
  const clock = new FakeClock();
  const director = new Director({
    engine: new TimedEngine(clock), backend: new TimedBackend(steps, clock), store: new InMemoryPieceStore(),
    memory: new InMemoryMemoryStore(), clock,
  });
  const handle = director.start({ prompt: "a lighthouse at dusk", settings: { ...DEFAULT_SETTINGS, seed: 7 } });
  const events: DirectorEvent[] = [];
  for (const type of ["debug", "progress"] as const) {
    handle.events.addEventListener(type, (e) => events.push((e as CustomEvent<DirectorEvent>).detail));
  }
  await handle.done;
  return { events, debug: events.filter((e): e is Debug => e.type === "debug") };
}

const usage = (inputTokens: number, outputTokens: number) => ({ inputTokens, outputTokens, cacheReadTokens: 0, cacheWriteTokens: 0 });

describe("debug event", () => {
  it("emits one debug event per round, before that round's progress, with clock-measured times", async () => {
    const { events, debug } = await run([
      { turn: t("interpret", { ops: [SKY] }), usage: usage(100, 10) },
      { turn: t("compose", { ops: [TERRAIN] }), usage: usage(200, 20) },
      { turn: t("refine", { finish: FINISH4 }), usage: usage(300, 30) },
    ]);
    expect(debug.map((d) => d.round)).toEqual([1, 2, 3]);
    events.forEach((e, i) => {
      if (e.type !== "debug") return;
      const next = events[i + 1];
      expect(next?.type).toBe("progress");
      expect((next as { round: number }).round).toBe(e.round);
    });
    expect(debug.map((d) => d.aiMs)).toEqual([AI_MS, AI_MS, AI_MS]);
    expect(debug.map((d) => d.usage.inputTokens)).toEqual([100, 200, 300]);
    expect(debug.map((d) => d.usage.outputTokens)).toEqual([10, 20, 30]);
    expect(debug[0]!.engineMs).toBe(RUN_MS); // round 1: runOps only
    expect(debug[1]!.engineMs).toBe(SUMMARY_MS + RUN_MS); // round 2: summary + runOps
    expect(debug[2]!.engineMs).toBe(SUMMARY_MS); // finish round: summary, no ops
  });

  it("sums both turns' time and usage when a round needs a repair turn", async () => {
    const { debug } = await run([
      { turn: { nonsense: true }, usage: usage(100, 10) },
      { turn: t("interpret", { ops: [SKY] }), usage: usage(50, 5) },
      { turn: t("refine", { finish: FINISH4 }), usage: usage(1, 1) },
    ]);
    expect(debug.map((d) => d.round)).toEqual([1, 2]);
    expect(debug[0]!.aiMs).toBe(2 * AI_MS);
    expect(debug[0]!.usage.inputTokens).toBe(150);
    expect(debug[0]!.usage.outputTokens).toBe(15);
    expect(debug[1]!.aiMs).toBe(AI_MS);
  });
});
