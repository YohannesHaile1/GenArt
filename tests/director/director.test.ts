import { describe, expect, it } from "vitest";
import { Director, type DirectorEvent } from "../../src/director/director";
import { Journal } from "../../src/director/journal";
import { newId } from "../../src/director/ids";
import { FakeBackend, type FakeStep } from "../../src/director/fakeBackend";
import { InProcessEngineClient } from "../../src/director/inProcessEngineClient";
import { InMemoryMemoryStore, InMemoryPieceStore } from "../../src/director/stores";
import { FakeClock } from "../../src/director/clock";
import { DEFAULT_SETTINGS, type GenerationSettings, type JournalEntry, type MemorySnapshot, type PieceRecord } from "../../src/shared/types";
import {
  FINISH4, GLOW_TECH, happyTurns, memoryWith, PALETTE, SKY, t, techLibrary, USE_GLOW,
} from "./fixtures";

const EVENT_TYPES = ["journal", "thought_delta", "progress", "frame", "paused", "canvas", "ended"] as const;

interface Setup {
  script: unknown[] | ((msg: { text: string; image?: string }, n: number) => FakeStep);
  settings?: Partial<GenerationSettings>;
  memory?: MemorySnapshot;
  store?: InMemoryPieceStore;
  engine?: InProcessEngineClient;
  rerunOf?: string;
  steps?: boolean; // script items are already FakeSteps
}

function run(o: Setup) {
  const clock = new FakeClock();
  const script = typeof o.script === "function"
    ? o.script
    : o.script.map((x) => (o.steps ? (x as FakeStep) : { turn: x }));
  const backend = new FakeBackend(script, { clock });
  const engine = o.engine ?? new InProcessEngineClient();
  const store = o.store ?? new InMemoryPieceStore();
  const memory = new InMemoryMemoryStore(o.memory);
  const director = new Director({ engine, backend, store, memory, clock });
  const settings: GenerationSettings = { ...DEFAULT_SETTINGS, seed: 7, ...o.settings };
  const input: { prompt: string; settings: GenerationSettings; rerunOf?: string } = { prompt: "a lighthouse at dusk", settings };
  if (o.rerunOf) input.rerunOf = o.rerunOf;
  const handle = director.start(input);
  const events: DirectorEvent[] = [];
  for (const type of EVENT_TYPES) handle.events.addEventListener(type, (e) => events.push((e as CustomEvent<DirectorEvent>).detail));
  const turns = () => backend.calls.filter((c) => c.kind === "turn").map((c) => (c.payload as { msg: { text: string; image?: string } }).msg);
  return { clock, backend, engine, store, memory, handle, events, turns };
}

/** The Director disposes its engine when a piece ends; these tests read the canvas afterwards, so keep it. */
const inspectable = (): InProcessEngineClient => {
  const e = new InProcessEngineClient();
  e.dispose = () => {};
  return e;
};

type Kind = JournalEntry["kind"];
const ofKind = <K extends Kind>(r: PieceRecord, k: K) => r.journal.filter((e): e is Extract<JournalEntry, { kind: K }> => e.kind === k);
const frames = (r: PieceRecord) => ofKind(r, "frame").map((f) => ({ round: f.round, reason: f.reason }));

describe("ids & journal", () => {
  it("newId is time-sortable with 8 random base36 chars", () => {
    const before = Date.now();
    const a = newId();
    const after = Date.now();
    expect(a).toMatch(/^[0-9a-z]+$/);
    const ts = parseInt(a.slice(0, -8), 36);
    expect(ts).toBeGreaterThanOrEqual(before);
    expect(ts).toBeLessThanOrEqual(after);
    expect(a.slice(-8)).toMatch(/^[0-9a-z]{8}$/);
    expect(newId()).not.toBe(a);
  });
  it("journal stamps t relative to start and drains unflushed entries once", () => {
    const clock = new FakeClock();
    clock.advance(1000);
    const seen: JournalEntry[] = [];
    const j = new Journal((e) => seen.push(e), clock);
    clock.advance(250);
    j.add(1, { kind: "look" });
    expect(j.entries).toEqual([{ t: 250, round: 1, kind: "look" }]);
    expect(seen).toHaveLength(1);
    expect(j.drainUnflushed()).toHaveLength(1);
    expect(j.drainUnflushed()).toHaveLength(0);
    j.add(2, { kind: "notice", level: "info", text: "x" });
    expect(j.drainUnflushed().map((e) => e.round)).toEqual([2]);
    expect(j.entries).toHaveLength(2);
  });
});

describe("Director — happy piece", () => {
  it("paints a full piece from prompt to saved record", async () => {
    const h = run({ script: happyTurns() });
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    expect(rec.verdict?.rating).toBe(4);
    expect(rec.rounds).toBe(6);
    // ordered subsequence of journal kinds
    const want = ["thought", "palette", "stage", "op", "technique:defined", "technique:used", "frame", "finish"];
    const keys = rec.journal.map((e) => (e.kind === "technique" ? `technique:${e.action}` : e.kind));
    let at = -1;
    for (const k of want) {
      const i = keys.indexOf(k, at + 1);
      expect(i, k).toBeGreaterThan(at);
      at = i;
    }
    expect(ofKind(rec, "op").every((e) => e.result.ok)).toBe(true);
    expect(rec.finalImageId).toBe(`piece/${rec.id}/final.png`);
    expect(h.store.blobs.has(rec.finalImageId as string)).toBe(true);
    const saved = await h.store.get(rec.id);
    expect(saved?.endedBy).toBe("artist");
    expect(saved?.journal.length).toBe(rec.journal.length);
    // events
    expect(h.events.filter((e) => e.type === "ended")).toHaveLength(1);
    const progress = h.events.filter((e): e is Extract<DirectorEvent, { type: "progress" }> => e.type === "progress");
    expect(progress.length).toBeGreaterThanOrEqual(6);
    expect(typeof progress[0]?.usagePct).toBe("number");
    expect(progress.at(-1)?.usagePct).toBeGreaterThan(0);
    expect(h.events.filter((e) => e.type === "journal")).toHaveLength(rec.journal.length);
    expect(h.backend.calls.filter((c) => c.kind === "close")).toHaveLength(1);
    expect(h.backend.calls[0]?.kind).toBe("open");
  });

  it("start returns synchronously and creates the in-progress record first", async () => {
    const store = new InMemoryPieceStore();
    const created: PieceRecord[] = [];
    const orig = store.create.bind(store);
    store.create = async (r) => { created.push(structuredClone(r)); await orig(r); };
    const h = run({ script: happyTurns(), store });
    expect(created).toHaveLength(0); // work begins on a microtask
    await h.handle.done;
    expect(created[0]?.endedBy).toBe("in_progress");
    expect(created[0]?.rounds).toBe(0);
  });

  it("flushes the journal after every round", async () => {
    const store = new InMemoryPieceStore();
    const appends: number[] = [];
    const orig = store.appendJournal.bind(store);
    store.appendJournal = async (id, entries) => { appends.push(entries[0]?.round ?? -1); await orig(id, entries); };
    const h = run({ script: happyTurns(), store });
    await h.handle.done;
    expect(appends).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("emits thought deltas and canvas events only for real bitmaps", async () => {
    const steps: FakeStep[] = happyTurns().map((turn) => ({ turn, thoughtChunks: 3 }));
    const engine = new InProcessEngineClient({ encoder: { bitmap: () => ({ fake: true }) as unknown as ImageBitmap } });
    const h = run({ script: steps, steps: true, engine });
    await h.handle.done;
    expect(h.events.filter((e) => e.type === "thought_delta").length).toBeGreaterThan(6);
    expect(h.events.filter((e) => e.type === "canvas").length).toBeGreaterThan(0);

    const h2 = run({ script: happyTurns() });
    await h2.handle.done;
    expect(h2.events.filter((e) => e.type === "canvas")).toHaveLength(0);
  });
});

describe("Director — round messages and looks", () => {
  const stages = ["interpret", "interpret", "compose", "compose", "compose", "compose", "compose", "compose", "compose"];
  const script = () => stages.map((s, i) => t(s, {
    ...(i === 0 ? { palette: PALETTE, ops: [SKY] } : {}),
    ...(i === 5 ? { requestLook: true } : {}),
    ...(i === 8 ? { finish: FINISH4 } : {}),
  }));

  it("builds round text and attaches look images on the right rounds", async () => {
    const h = run({ script: script() });
    const rec = await h.handle.done;
    const msgs = h.turns();
    expect(msgs).toHaveLength(9);
    expect(msgs[0]?.text.startsWith("ROUND 1")).toBe(true);
    expect(msgs[1]?.text).toContain("RESULTS r1:");
    expect(msgs[1]?.text).toContain("CANVAS:");
    const withImage = msgs.map((m, i) => (m.image ? i + 1 : 0)).filter((n) => n > 0);
    // r2: after the round-1 stage change; r4: after the r3 stage change; r5 & r9: round % 4 == 1; r7: requested look
    expect(withImage).toEqual([2, 4, 5, 7, 9]);
    expect(msgs[0]?.image).toBeUndefined();
    for (const m of msgs) if (m.image) expect(m.image).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(ofKind(rec, "look").map((e) => e.round)).toEqual([2, 4, 5, 7, 9]);
  });
});

describe("Director — frames", () => {
  it("takes interval, stage-change and a single final frame", async () => {
    const turns = [
      t("interpret", { palette: PALETTE, ops: [SKY] }),
      t("interpret"),
      t("compose"),
      t("compose"),
      t("compose"),
      t("compose", { finish: FINISH4 }),
    ];
    const h = run({ script: turns, settings: { snapshotEvery: 2 } });
    const rec = await h.handle.done;
    expect(frames(rec)).toEqual([
      { round: 2, reason: "interval" },
      { round: 3, reason: "stage_change" },
      { round: 4, reason: "interval" },
      { round: 6, reason: "final" },
    ]);
    expect(rec.frameIds).toEqual(ofKind(rec, "frame").map((f) => f.frameId));
    for (const id of rec.frameIds) {
      expect(id).toMatch(new RegExp(`^piece/${rec.id}/frame/\\d+\\.jpg$`));
      expect(h.store.blobs.has(id)).toBe(true);
    }
    const ev = h.events.filter((e) => e.type === "frame");
    expect(ev).toHaveLength(4);
  });

  it("happy piece: never two frames in one round", async () => {
    const h = run({ script: happyTurns(), settings: { snapshotEvery: 2 } });
    const rec = await h.handle.done;
    const rounds = frames(rec).map((f) => f.round);
    expect(new Set(rounds).size).toBe(rounds.length);
    expect(frames(rec).at(-1)).toEqual({ round: 6, reason: "final" });
    expect(frames(rec).some((f) => f.round === 1)).toBe(false);
  });
});

describe("Director — techniques", () => {
  it("a technique is usable from the round after it is defined", async () => {
    const turns = [
      t("interpret", { palette: PALETTE, ops: [SKY] }),
      t("compose"),
      t("experiment", { defineTechniques: [GLOW_TECH], ops: [USE_GLOW] }),
      t("experiment", { ops: [USE_GLOW, USE_GLOW] }),
      t("refine", { finish: FINISH4 }),
    ];
    const h = run({ script: turns });
    const rec = await h.handle.done;
    const r3 = rec.journal.filter((e) => e.round === 3);
    expect(r3.some((e) => e.kind === "skipped" && e.reason.includes("unknown op") && e.reason.includes("technique:soft-glow"))).toBe(true);
    expect(r3.some((e) => e.kind === "op")).toBe(false);
    expect(r3.some((e) => e.kind === "technique" && e.action === "defined" && e.name === "soft-glow")).toBe(true);
    const r4ops = ofKind(rec, "op").filter((e) => e.round === 4);
    expect(r4ops).toHaveLength(2);
    expect(r4ops.every((e) => e.result.ok)).toBe(true);
    expect(ofKind(rec, "technique").filter((e) => e.action === "used" && e.round === 4)).toHaveLength(2);
    expect(h.turns()[3]?.text).toContain("SKIPPED: unknown op: technique:soft-glow");
  });

  it("caps the library at 24 by retiring the least-recently-used (never-used first)", async () => {
    const lib = techLibrary(24);
    const newDef = { ...GLOW_TECH, name: "fresh-idea" };
    const turns = [
      t("interpret", { palette: PALETTE, ops: [{ op: "technique:tech-0", params: {} }] }),
      t("compose", { defineTechniques: [newDef] }),
      t("compose", { ops: [{ op: "technique:tech-1", params: {} }, { op: "technique:tech-0", params: {} }, { op: "technique:fresh-idea", params: { c: "p1" } }] }),
      t("refine", { finish: FINISH4 }),
    ];
    const h = run({ script: turns, memory: memoryWith("notes", lib) });
    const rec = await h.handle.done;
    const retired = ofKind(rec, "technique").filter((e) => e.action === "retired");
    expect(retired.map((e) => e.name)).toEqual(["tech-1"]); // tech-0 was used in round 1; tech-1 is the oldest never-used
    expect(ofKind(rec, "notice").some((n) => n.text === "retired tech-1 to make room")).toBe(true);
    const r3 = rec.journal.filter((e) => e.round === 3);
    expect(r3.some((e) => e.kind === "skipped" && e.reason === "unknown op: technique:tech-1")).toBe(true);
    expect(ofKind(rec, "op").filter((e) => e.round === 3).map((e) => e.call.op)).toEqual(["technique:tech-0", "technique:fresh-idea"]);
  });

  it("tolerates retiring unknown technique names", async () => {
    const turns = [
      t("interpret", { palette: PALETTE, retireTechniques: ["nope", "tech-2"] }),
      t("refine", { finish: FINISH4 }),
    ];
    const h = run({ script: turns, memory: memoryWith("", techLibrary(3)) });
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    expect(ofKind(rec, "technique").filter((e) => e.action === "retired").map((e) => e.name)).toEqual(["tech-2"]);
  });
});

describe("Director — direction change and fresh start", () => {
  it("journals a direction change and takes a direction_change frame", async () => {
    const turns = [
      t("interpret", { palette: PALETTE, ops: [SKY] }),
      t("interpret", { changeDirection: { reason: "the sky is too busy" }, ops: [SKY] }),
      t("compose"),
      t("refine", { finish: FINISH4 }),
    ];
    const h = run({ script: turns });
    const rec = await h.handle.done;
    expect(ofKind(rec, "direction_change")).toEqual([expect.objectContaining({ round: 2, reason: "the sky is too busy" })]);
    expect(frames(rec)).toContainEqual({ round: 2, reason: "direction_change" });
    expect(frames(rec).filter((f) => f.round === 2)).toHaveLength(1);
    expect(h.turns()[2]?.image).toBeDefined(); // look after a direction change
  });

  it("fresh start resets the canvas to palette[0]", async () => {
    const turns = [
      t("interpret", { palette: PALETTE, ops: [SKY] }),
      t("compose", { freshStart: { reason: "start over" }, finish: FINISH4 }),
    ];
    const h = run({ script: turns, engine: inspectable() });
    const rec = await h.handle.done;
    const { summary } = await h.engine.summary();
    expect(summary.dominant[0]?.color).toBe(PALETTE[0]);
    expect(summary.dominant[0]?.share).toBeCloseTo(1, 5);
    expect(ofKind(rec, "fresh_start")).toEqual([expect.objectContaining({ round: 2, reason: "start over" })]);
    expect(frames(rec)).toEqual([{ round: 2, reason: "fresh_start" }, { round: 2, reason: "final" }]);
  });

  it("fresh start without a palette uses the dominant color", async () => {
    const turns = [
      t("interpret", { ops: [{ op: "fill", params: { color: "#224466" } }] }),
      t("compose", { freshStart: { reason: "again" }, finish: FINISH4 }),
    ];
    const h = run({ script: turns, engine: inspectable() });
    await h.handle.done;
    const { summary } = await h.engine.summary();
    expect(summary.dominant[0]?.color).toBe("#224466");
  });
});

describe("Director — invalid turns", () => {
  it("sends one repair retry and continues with the repaired turn", async () => {
    const h = run({ script: ["not json", ...happyTurns()] });
    const rec = await h.handle.done;
    const msgs = h.turns();
    expect(msgs[1]?.text).toBe("Your last reply could not be used: not an object. Reply again with one valid JSON object.");
    expect(msgs[1]?.image).toBeUndefined();
    expect(rec.rounds).toBe(6);
    expect(rec.endedBy).toBe("artist");
  });

  it("records a skipped round after a second failure and keeps painting", async () => {
    const h = run({ script: ["not json", "still not json", t("interpret", { palette: PALETTE }), t("refine", { finish: FINISH4 })] });
    const rec = await h.handle.done;
    const msgs = h.turns();
    expect(msgs).toHaveLength(4);
    expect(msgs[2]?.text.startsWith("ROUND 2")).toBe(true);
    expect(ofKind(rec, "skipped").some((e) => e.round === 1)).toBe(true);
    expect(rec.rounds).toBe(3);
    expect(rec.endedBy).toBe("artist");
  });
});

describe("Director — budgets", () => {
  it("ends by rounds after a FINAL ROUND message", async () => {
    const h = run({ script: () => ({ turn: t("compose", { ops: [] }) }), settings: { roundBudget: 3 } });
    const rec = await h.handle.done;
    const msgs = h.turns();
    expect(msgs).toHaveLength(3);
    expect(msgs[2]?.text).toContain("FINAL ROUND");
    expect(msgs[1]?.text).not.toContain("FINAL ROUND");
    expect(rec.endedBy).toBe("rounds");
    expect(rec.verdict).toBeNull();
    expect(ofKind(rec, "finish")).toEqual([expect.objectContaining({ verdict: null, endedBy: "rounds" })]);
    expect(frames(rec).at(-1)?.reason).toBe("final");
  });

  it("ends by usage when the weighted usage runs out", async () => {
    const h = run({
      script: () => ({ turn: t("compose"), usage: { inputTokens: 60_000 } }),
      settings: { usageBudgetTokens: 100_000 },
    });
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("usage");
    expect(h.turns()).toHaveLength(2);
  });
});

describe("Director — rerun", () => {
  it("uses the original record's memory snapshot and sets isRerunOf", async () => {
    const store = new InMemoryPieceStore();
    const first = run({ script: happyTurns(), store, memory: memoryWith("ORIGINAL NOTES") });
    const orig = await first.handle.done;
    const h = run({ script: happyTurns(), store, memory: memoryWith("CURRENT NOTES"), rerunOf: orig.id });
    const rec = await h.handle.done;
    const open = h.backend.calls.find((c) => c.kind === "open")?.payload as { systemPrompt: string };
    expect(open.systemPrompt).toContain("ORIGINAL NOTES");
    expect(open.systemPrompt).not.toContain("CURRENT NOTES");
    expect(rec.isRerunOf).toBe(orig.id);
    expect(rec.memorySnapshot.notes).toBe("ORIGINAL NOTES");
    expect(rec.id).not.toBe(orig.id);
  });

  it("is deterministic: the same seed and turns give the same canvas", async () => {
    const a = run({ script: happyTurns(), engine: inspectable() });
    await a.handle.done;
    const b = run({ script: happyTurns(), engine: inspectable() });
    await b.handle.done;
    expect((await a.engine.summary()).summary).toEqual((await b.engine.summary()).summary);
  });
});

describe("Director — storage failures", () => {
  it("keeps painting when the store throws and reports a notice", async () => {
    const store = new InMemoryPieceStore();
    store.putBlob = async () => { throw new Error("quota exceeded"); };
    store.appendJournal = async () => { throw new Error("quota exceeded"); };
    const h = run({ script: happyTurns(), store });
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    expect(rec.rounds).toBe(6);
    expect(rec.finalImageId).toBeNull();
    expect(ofKind(rec, "notice").some((n) => n.level === "warn" && n.text.includes("quota exceeded"))).toBe(true);
  });

  it("finishes even if create and finalize fail", async () => {
    const store = new InMemoryPieceStore();
    store.create = async () => { throw new Error("disk full"); };
    store.finalize = async () => { throw new Error("disk full"); };
    const h = run({ script: happyTurns(), store });
    const rec = await h.handle.done;
    expect(rec.endedBy).toBe("artist");
    expect(h.events.some((e) => e.type === "ended")).toBe(true);
  });
});
