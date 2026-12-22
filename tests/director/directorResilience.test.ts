import { describe, expect, it } from "vitest";
import { Director, type DirectorEvent, type ReflectFn } from "../../src/director/director";
import { FakeBackend, type FakeStep } from "../../src/director/fakeBackend";
import { InProcessEngineClient } from "../../src/director/inProcessEngineClient";
import { InMemoryMemoryStore, InMemoryPieceStore } from "../../src/director/stores";
import { FakeClock } from "../../src/director/clock";
import { DEFAULT_SETTINGS, type GenerationSettings, type JournalEntry, type PieceRecord } from "../../src/shared/types";
import { happyTurns, t } from "./fixtures";

const EVENT_TYPES = ["journal", "thought_delta", "progress", "frame", "paused", "canvas", "ended"] as const;

type Msg = { text: string; image?: string };
type Paused = Extract<DirectorEvent, { type: "paused" }>;

interface Setup {
  script: FakeStep[] | ((msg: Msg, n: number) => FakeStep);
  settings?: Partial<GenerationSettings>;
  reflect?: ReflectFn;
  rerunOf?: string;
  engine?: InProcessEngineClient;
}

function run(o: Setup) {
  const clock = new FakeClock();
  const backend = new FakeBackend(o.script, { clock });
  const engine = o.engine ?? new InProcessEngineClient();
  const store = new InMemoryPieceStore();
  const memory = new InMemoryMemoryStore();
  const deps = { engine, backend, store, memory, clock, ...(o.reflect ? { reflect: o.reflect } : {}) };
  const director = new Director(deps);
  const settings: GenerationSettings = { ...DEFAULT_SETTINGS, seed: 7, ...o.settings };
  const handle = director.start(o.rerunOf ? { prompt: "a lighthouse at dusk", settings, rerunOf: o.rerunOf } : { prompt: "a lighthouse at dusk", settings });
  const events: DirectorEvent[] = [];
  for (const type of EVENT_TYPES) handle.events.addEventListener(type, (e) => events.push((e as CustomEvent<DirectorEvent>).detail));
  let settled = false;
  void handle.done.then(() => { settled = true; }, () => { settled = true; });
  const turns = (): Msg[] => backend.calls.filter((c) => c.kind === "turn").map((c) => (c.payload as { msg: Msg }).msg);
  const opens = () => backend.calls.filter((c) => c.kind === "open").map((c) => c.payload as { systemPrompt: string; schema: object });
  const paused = (): Paused[] => events.filter((e): e is Paused => e.type === "paused");
  return { clock, backend, engine, store, handle, events, turns, opens, paused, isSettled: () => settled };
}

/** Let the Director run until cond() holds (only real macrotask ticks; fake time does not move). */
async function until(cond: () => boolean, max = 2000): Promise<void> {
  for (let i = 0; i < max; i++) {
    if (cond()) return;
    await new Promise((r) => setImmediate(r));
  }
  throw new Error("condition not reached");
}

const ofKind = <K extends JournalEntry["kind"]>(r: PieceRecord, k: K) =>
  r.journal.filter((e): e is Extract<JournalEntry, { kind: K }> => e.kind === k);

const ok = (turns: unknown[]): FakeStep[] => turns.map((turn) => ({ turn }));

describe("Director — pausing on backend errors", () => {
  it("usage_limit pauses with resetsAt, freezes the clock, and retry resends the identical round message", async () => {
    const h6 = happyTurns();
    const script: FakeStep[] = [
      ...ok(h6.slice(0, 2)),
      { error: "usage_limit", message: "Your Claude usage limit has been reached.", resetsAt: 1_900_000_000_000 },
      ...ok(h6.slice(2)),
    ];
    const h = run({ script });
    await until(() => h.paused().length === 1);
    expect(h.paused()[0]).toEqual({
      type: "paused", code: "usage_limit", message: "Your Claude usage limit has been reached.", resetsAt: 1_900_000_000_000,
    });
    const before = h.turns().length;
    expect(before).toBe(3);
    h.clock.advance(10 * 60_000); // paused time is not active time
    h.handle.retry();
    const rec = await h.handle.done;
    const ts = h.turns();
    expect(ts[3]?.text).toBe(ts[2]?.text);
    expect(ts[3]?.text.startsWith("ROUND 3")).toBe(true);
    expect(rec.endedBy).toBe("artist");
    expect(rec.verdict?.rating).toBe(4);
    expect(rec.durationMs).toBeLessThan(1000);
    expect(h.opens()).toHaveLength(1); // same session
    expect(ofKind(rec, "notice").some((n) => n.level === "error" && n.text.includes("usage limit"))).toBe(true);
  });

  it("end() during a pause saves the piece with endedBy error, a PNG and no verdict", async () => {
    const h6 = happyTurns();
    const script: FakeStep[] = [...ok(h6.slice(0, 2)), { error: "network", message: "Couldn't reach Claude." }];
    const h = run({ script });
    await until(() => h.paused().length === 1);
    expect(h.paused()[0]?.resetsAt).toBeUndefined();
    h.handle.end();
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("error");
    expect(rec.verdict).toBeNull();
    expect(rec.finalImageId).toBe(`piece/${rec.id}/final.png`);
    expect(h.store.blobs.has(rec.finalImageId as string)).toBe(true);
    expect(ofKind(rec, "notice").some((n) => n.level === "error" && n.text === "Couldn't reach Claude.")).toBe(true);
    expect((await h.store.get(rec.id))?.endedBy).toBe("error");
    expect(h.turns()).toHaveLength(3);
  });

  it("helper_down pauses, pauses again while still down, then recovers", async () => {
    const h6 = happyTurns();
    const script: FakeStep[] = [
      ...ok(h6.slice(0, 2)),
      { error: "helper_down", message: "down" },
      { error: "helper_down", message: "down" },
      ...ok(h6.slice(2)),
    ];
    const h = run({ script });
    await until(() => h.paused().length === 1);
    h.handle.retry();
    await until(() => h.paused().length === 2);
    h.handle.retry();
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    expect(h.paused().map((p) => p.code)).toEqual(["helper_down", "helper_down"]);
    expect(h.opens()).toHaveLength(3); // session reopened on each retry
  });

  it("a lost session (aborted) is reopened with the same system prompt and a catch-up turn with an image", async () => {
    const h6 = happyTurns();
    const script: FakeStep[] = [...ok(h6.slice(0, 2)), { error: "aborted", message: "The session was closed." }, ...ok(h6.slice(2))];
    const h = run({ script });
    await until(() => h.paused().length === 1);
    h.handle.retry();
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    const opens = h.opens();
    expect(opens).toHaveLength(2);
    expect(opens[1]?.systemPrompt).toBe(opens[0]?.systemPrompt);
    expect(opens[1]?.schema).toEqual(opens[0]?.schema);
    // the open precedes the catch-up turn
    const kinds = h.backend.calls.map((c) => c.kind);
    expect(kinds.slice(0, 6)).toEqual(["open", "turn", "turn", "turn", "close", "open"]);
    const catchUp = h.turns()[3];
    expect(catchUp?.text.startsWith("The conversation was restarted.")).toBe(true);
    expect(catchUp?.text).toContain("ROUND 3");
    expect(catchUp?.text).toContain("Stages so far: interpret, compose");
    expect(typeof catchUp?.image).toBe("string");
    expect((catchUp?.image ?? "").length).toBeGreaterThan(0);
  });

  it("a session dropped for a reopen is closed on the helper (aborted and helper_down)", async () => {
    const h6 = happyTurns();
    const script: FakeStep[] = [
      ...ok(h6.slice(0, 2)),
      { error: "helper_down", message: "down" },
      { error: "aborted", message: "gone" },
      ...ok(h6.slice(2)),
    ];
    const h = run({ script });
    await until(() => h.paused().length === 1);
    h.handle.retry();
    await until(() => h.paused().length === 2);
    h.handle.retry();
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    const closed = h.backend.calls.filter((c) => c.kind === "close").map((c) => (c.payload as { id: string }).id);
    // fake-1 dropped after helper_down, fake-2 dropped after aborted, fake-3 closed at finalize
    expect(closed).toEqual(["fake-1", "fake-2", "fake-3"]);
  });

  it("a failing close of a dropped session does not stop the reopen", async () => {
    const h6 = happyTurns();
    const h = run({ script: [...ok(h6.slice(0, 2)), { error: "aborted", message: "gone" }, ...ok(h6.slice(2))] });
    const origClose = h.backend.close.bind(h.backend);
    let first = true;
    h.backend.close = (s) => {
      if (first) {
        first = false;
        throw new Error("helper unreachable");
      }
      return origClose(s);
    };
    await until(() => h.paused().length === 1);
    h.handle.retry();
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    expect(h.opens()).toHaveLength(2);
  });

  it("a retry() sent synchronously from the paused listener resumes", async () => {
    const h6 = happyTurns();
    const h = run({ script: [...ok(h6.slice(0, 2)), { error: "network", message: "net" }, ...ok(h6.slice(2))] });
    h.handle.events.addEventListener("paused", () => h.handle.retry());
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    expect(h.paused()).toHaveLength(1);
  });

  it("an end() sent synchronously from the paused listener ends with error", async () => {
    const h6 = happyTurns();
    const h = run({ script: [...ok(h6.slice(0, 2)), { error: "network", message: "net" }, ...ok(h6.slice(2))] });
    h.handle.events.addEventListener("paused", () => h.handle.end());
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("error");
    expect(h.turns()).toHaveLength(3);
  });

  it("a retry during a slow journal flush is not lost", async () => {
    const h6 = happyTurns();
    const h = run({ script: [...ok(h6.slice(0, 2)), { error: "network", message: "net" }, ...ok(h6.slice(2))] });
    const orig = h.store.appendJournal.bind(h.store);
    let release: (() => void) | null = null;
    h.store.appendJournal = async (id, entries) => {
      if (entries.some((e) => e.kind === "notice" && e.level === "error")) await new Promise<void>((r) => { release = r; });
      await orig(id, entries);
    };
    await until(() => h.paused().length === 1 && release !== null);
    h.handle.retry(); // while the flush is still pending
    (release as unknown as () => void)();
    expect((await h.handle.done).endedBy).toBe("artist");
  });

  it("the catch-up stays owed until a catch-up turn succeeds", async () => {
    const h6 = happyTurns();
    const script: FakeStep[] = [
      ...ok(h6.slice(0, 2)),
      { error: "aborted", message: "gone" },
      { error: "usage_limit", message: "limit", resetsAt: 5 },
      ...ok(h6.slice(2)),
    ];
    const h = run({ script });
    await until(() => h.paused().length === 1);
    h.handle.retry();
    await until(() => h.paused().length === 2);
    h.handle.retry();
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    expect(h.opens()).toHaveLength(2); // the reopened session is kept after usage_limit
    const ts = h.turns();
    for (const i of [3, 4]) {
      expect(ts[i]?.text.startsWith("The conversation was restarted.")).toBe(true);
      expect(ts[i]?.text).toContain("ROUND 3");
      expect((ts[i]?.image ?? "").length).toBeGreaterThan(0);
    }
    expect(ts[5]?.text.startsWith("ROUND 4")).toBe(true); // owed no longer
  });

  it("a resend that fails with aborted reopens straight away", async () => {
    const h6 = happyTurns();
    const script: FakeStep[] = [
      ...ok(h6.slice(0, 2)),
      { error: "network", message: "net" },
      { error: "aborted", message: "gone" },
      ...ok(h6.slice(2)),
    ];
    const h = run({ script });
    await until(() => h.paused().length === 1);
    h.handle.retry();
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    expect(h.paused()).toHaveLength(1);
    expect(h.opens()).toHaveLength(2);
    expect(h.turns()[4]?.text.startsWith("The conversation was restarted.")).toBe(true);
  });

  it("an engine crash pauses with code internal; retry re-runs the engine call", async () => {
    const engine = new InProcessEngineClient();
    const orig = engine.runOps.bind(engine);
    let fails = 1;
    engine.runOps = async (r) => {
      if (r.round === 2 && fails-- > 0) throw new Error("engine worker error: crashed");
      return orig(r);
    };
    const h = run({ script: ok(happyTurns()), engine });
    await until(() => h.paused().length === 1);
    expect(h.paused()[0]?.code).toBe("internal");
    h.handle.retry();
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    expect(h.turns()).toHaveLength(6);
    expect(ofKind(rec, "op").every((e) => e.result.ok)).toBe(true);
  });
});

describe("Director — stop and hard limits", () => {
  it("slow AI: the 300 s ceiling interrupts the in-flight turn and ends with time", async () => {
    let n = 0;
    const h = run({
      script: () => ({ turn: t(n++ === 0 ? "interpret" : "compose"), delayMs: 20_000 }),
      settings: { timeBudgetSec: 300 },
    });
    // Move fake time only while a turn is in flight, one full turn delay at a time.
    let seen = 0;
    for (;;) {
      await until(() => h.isSettled() || h.turns().length > seen);
      if (h.isSettled()) break;
      seen = h.turns().length;
      expect(h.clock.now()).toBeLessThan(300_000); // no turn ever starts at or after the ceiling
      h.clock.advance(20_000);
    }
    const rec = await h.handle.done;
    expect(h.backend.calls.some((c) => c.kind === "interrupt")).toBe(true);
    expect(rec.endedBy).toBe("time");
    expect(rec.verdict).toBeNull();
    expect(rec.durationMs).toBeLessThanOrEqual(300_000 + 50);
    expect((await h.store.get(rec.id))?.endedBy).toBe("time");
    expect(rec.finalImageId).not.toBeNull();
    // the interrupted turn's ops are discarded: the last turn produced no journal thought
    expect(ofKind(rec, "thought").length).toBe(rec.rounds);
    expect(h.turns().length).toBe(rec.rounds + 1);
    expect(rec.rounds).toBe(14); // 15th turn (started at 280 s, final round) was cut off at 300 s
  });

  it("stop() mid-turn interrupts, ends user_stop, saves the PNG, never reflects; twice is harmless", async () => {
    const reflectCalls: unknown[] = [];
    const reflect: ReflectFn = async (ctx) => { reflectCalls.push(ctx); return { usage: null }; };
    const h6 = happyTurns();
    const script: FakeStep[] = [...ok(h6.slice(0, 2)), { turn: h6[2], delayMs: 60_000 }, ...ok(h6.slice(3))];
    const h = run({ script, reflect });
    await until(() => h.turns().length === 3);
    h.handle.stop();
    h.handle.stop();
    const rec = await h.handle.done;
    h.handle.stop();
    expect(h.backend.calls.filter((c) => c.kind === "interrupt")).toHaveLength(1);
    expect(rec.endedBy).toBe("user_stop");
    expect(rec.verdict).toBeNull();
    expect(h.turns()).toHaveLength(3);
    expect(rec.finalImageId).not.toBeNull();
    expect(h.store.blobs.has(rec.finalImageId as string)).toBe(true);
    expect(reflectCalls).toHaveLength(0);
    expect(h.events.filter((e) => e.type === "ended")).toHaveLength(1);
  });

  it("stop() during a pause ends user_stop", async () => {
    const h6 = happyTurns();
    const h = run({ script: [...ok(h6.slice(0, 1)), { error: "network" }] });
    await until(() => h.paused().length === 1);
    h.handle.stop();
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("user_stop");
    expect(h.turns()).toHaveLength(2);
  });

  it("roundBudget 2 without finish: exactly 2 turns, endedBy rounds, verdict null", async () => {
    const h = run({ script: ok([t("interpret", { palette: ["#000000", "#ffffff"] }), t("compose"), t("compose")]), settings: { roundBudget: 2 } });
    const rec = await h.handle.done;
    expect(h.turns()).toHaveLength(2);
    expect(rec.endedBy).toBe("rounds");
    expect(rec.verdict).toBeNull();
  });
});

describe("Director — reflect hook and notices", () => {
  const recorder = (result: Awaited<ReturnType<ReflectFn>> | Error) => {
    const calls: Parameters<ReflectFn>[0][] = [];
    const fn: ReflectFn = async (ctx) => {
      calls.push(ctx);
      if (result instanceof Error) throw result;
      return result;
    };
    return { calls, fn };
  };

  it("is called once for an artist end with the record and piece techniques; usage is added", async () => {
    const r = recorder({ usage: { inputTokens: 500, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 } });
    const h = run({ script: ok(happyTurns()), reflect: r.fn });
    const rec = await h.handle.done;
    expect(r.calls).toHaveLength(1);
    const ctx = r.calls[0];
    expect(ctx?.record.endedBy).toBe("artist");
    expect(ctx?.record.id).toBe(rec.id);
    expect(ctx?.pieceTechniques.map((x) => x.name)).toEqual(["soft-glow"]);
    expect(typeof ctx?.systemPrompt).toBe("string");
    expect(rec.usage.inputTokens).toBe(6 * 1000 + 500);
    expect(rec.usage.outputTokens).toBe(6 * 100 + 50);
    expect((await h.store.get(rec.id))?.usage.inputTokens).toBe(6500);
    // reflect runs after the session is closed
    expect(h.backend.calls.at(-1)?.kind).toBe("close");
  });

  it("is called for rounds and time ends", async () => {
    const r = recorder({ usage: null });
    const h = run({ script: ok([t("interpret", { palette: ["#000000", "#ffffff"] }), t("compose")]), settings: { roundBudget: 2 }, reflect: r.fn });
    expect((await h.handle.done).endedBy).toBe("rounds");
    expect(r.calls).toHaveLength(1);
  });

  it("is not called for a rerun or an error end", async () => {
    const r1 = recorder({ usage: null });
    const a = run({ script: ok(happyTurns()), reflect: r1.fn, rerunOf: "nope" });
    expect((await a.handle.done).endedBy).toBe("artist");
    expect(r1.calls).toHaveLength(0);

    const r2 = recorder({ usage: null });
    const b = run({ script: [{ error: "network" }], reflect: r2.fn });
    await until(() => b.paused().length === 1);
    b.handle.end();
    expect((await b.handle.done).endedBy).toBe("error");
    expect(r2.calls).toHaveLength(0);
  });

  it("a reflect error or exception becomes a warn notice and the record is still saved", async () => {
    for (const result of [{ usage: null, error: "x" }, new Error("x")]) {
      const r = recorder(result);
      const h = run({ script: ok(happyTurns()), reflect: r.fn });
      const rec = await h.handle.done;
      const warn = ofKind(rec, "notice").filter((n) => n.level === "warn" && n.text === "Memory update failed: x");
      expect(warn).toHaveLength(1);
      const saved = await h.store.get(rec.id);
      expect(saved?.endedBy).toBe("artist");
      expect(saved?.journal.some((e) => e.kind === "notice" && e.text === "Memory update failed: x")).toBe(true);
      expect(rec.usage.inputTokens).toBe(6000);
    }
  });

  it("input over 60 000 tokens gives one warn notice per piece", async () => {
    const script: FakeStep[] = happyTurns().map((turn, i) => (i >= 2 ? { turn, usage: { inputTokens: 70_000 } } : { turn }));
    const h = run({ script, settings: { usageBudgetTokens: 10_000_000 } });
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    const warns = ofKind(rec, "notice").filter((n) => n.level === "warn" && /context/i.test(n.text));
    expect(warns).toHaveLength(1);
    expect(warns[0]?.round).toBe(3);
  });

  it("no notice at exactly 60 000", async () => {
    const script: FakeStep[] = happyTurns().map((turn) => ({ turn, usage: { inputTokens: 60_000 } }));
    const rec = await run({ script, settings: { usageBudgetTokens: 10_000_000 } }).handle.done;
    expect(ofKind(rec, "notice").filter((n) => /context/i.test(n.text))).toHaveLength(0);
  });
});

describe("Director — frames", () => {
  it("does not emit a frame event when the frame could not be stored", async () => {
    const h = run({ script: ok(happyTurns()) });
    h.store.putBlob = async () => { throw new Error("quota exceeded"); };
    const rec = await h.handle.done;
    expect(rec.frameIds).toHaveLength(0);
    expect(h.events.filter((e) => e.type === "frame")).toHaveLength(0);
  });
});
