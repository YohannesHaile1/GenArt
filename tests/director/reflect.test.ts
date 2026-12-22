import { describe, expect, it } from "vitest";
import { FakeBackend } from "../../src/director/fakeBackend";
import {
  createReflect, mergeTechniques, pieceStats, REFLECTION_SCHEMA, techniqueHistory,
} from "../../src/director/reflect";
import { InMemoryMemoryStore } from "../../src/director/stores";
import { DEFAULT_SETTINGS, type JournalEntry, type PieceRecord } from "../../src/shared/types";
import { memoryWith, techLibrary } from "./fixtures";

const call = (op: string) => ({ op, params: {} });
const result = { ok: true } as never;
const j = (round: number, e: Record<string, unknown>): JournalEntry => ({ t: round, round, ...e }) as JournalEntry;

function journal(): JournalEntry[] {
  return [
    j(1, { kind: "stage", from: null, to: "interpret" }),
    j(1, { kind: "op", call: call("sky_gradient"), result }),
    j(2, { kind: "stage", from: "interpret", to: "compose" }),
    j(2, { kind: "op", call: call("freeform"), result }),
    j(2, { kind: "op", call: call("freeform"), result }),
    j(3, { kind: "technique", action: "defined", name: "ember-bloom" }),
    j(3, { kind: "stage", from: "compose", to: "experiment" }),
    j(3, { kind: "op", call: call("sky_gradient"), result }),
    j(3, { kind: "op", call: call("freeform"), result }),
    j(4, { kind: "technique", action: "used", name: "ember-bloom" }),
    j(4, { kind: "technique", action: "used", name: "tech-1" }),
    j(5, { kind: "technique", action: "retired", name: "tech-2" }),
    j(5, { kind: "technique", action: "used", name: "ember-bloom" }),
    j(5, { kind: "stage", from: "experiment", to: "refine" }),
    j(5, { kind: "direction_change", reason: "warmer" }),
  ];
}

function record(extra: Partial<PieceRecord> = {}): PieceRecord {
  return {
    id: "p1", createdAt: 0, prompt: "x", settings: { ...DEFAULT_SETTINGS, seed: 1, model: "m-test", effort: "high" },
    memorySnapshot: memoryWith(""), journal: journal(), frameIds: [], finalImageId: null,
    verdict: { rating: 4, reason: "warm glow works" }, endedBy: "artist",
    usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
    durationMs: 1, rounds: 5, ...extra,
  };
}

describe("mergeTechniques", () => {
  it("unions by name with the piece version winning", () => {
    const mem = techLibrary(2);
    const piece = [{ ...mem[0]!, description: "changed" }, ...techLibrary(3).slice(2)];
    const out = mergeTechniques(mem, piece, [], [], [], []);
    expect(out.map((t) => t.name)).toEqual(["tech-0", "tech-1", "tech-2"]);
    expect(out[0]!.description).toBe("changed");
  });
  it("removes retired-during-piece and retire names", () => {
    const out = mergeTechniques(techLibrary(4), techLibrary(4), ["tech-0"], ["tech-3"], [], []);
    expect(out.map((t) => t.name)).toEqual(["tech-1", "tech-2"]);
  });
  it("caps at 24 with LRU and keep protection", () => {
    const lib = techLibrary(30);
    const keep = lib.slice(0, 5).map((t) => t.name);
    const usedOrder = lib.map((t) => t.name); // tech-0 oldest
    const out = mergeTechniques(lib, lib, [], [], keep, usedOrder);
    expect(out).toHaveLength(24);
    for (const k of keep) expect(out.map((t) => t.name)).toContain(k);
    expect(out.map((t) => t.name)).not.toContain("tech-5");
  });
  it("treats never-used as oldest and drops oldest keep if still over", () => {
    const lib = techLibrary(26);
    const all = lib.map((t) => t.name);
    const out = mergeTechniques(lib, lib, [], [], all, all.slice(2));
    expect(out).toHaveLength(24);
    expect(out.map((t) => t.name)).not.toContain("tech-0");
    expect(out.map((t) => t.name)).not.toContain("tech-1");
  });
});

describe("techniqueHistory / pieceStats", () => {
  it("returns retired names and use order (oldest first)", () => {
    expect(techniqueHistory(journal())).toEqual({
      retiredDuringPiece: ["tech-2"],
      usedOrder: ["tech-1", "ember-bloom"],
    });
  });
  it("pieceStats exact string", () => {
    expect(pieceStats(record())).toBe(
      "ops: sky_gradient×2, freeform×3 | stages: interpret→compose→experiment→refine | fresh starts 0 | direction changes 1 | techniques used: ember-bloom, tech-1",
    );
  });
});

const REFLECTION = { reflection: "r", notes: "new notes", keepTechniques: ["tech-0"], retireTechniques: ["tech-1"] };
const mem0 = () => new InMemoryMemoryStore(memoryWith("old notes", techLibrary(3)));

describe("createReflect", () => {
  it("opens a new session, commits merged memory, closes", async () => {
    const backend = new FakeBackend([{ turn: REFLECTION, usage: { inputTokens: 7 } }]);
    const memory = mem0();
    const rec = record();
    const res = await createReflect()({ backend, systemPrompt: "SYS", record: rec, pieceTechniques: techLibrary(3), memory });
    const open = backend.calls[0]!;
    expect(open.kind).toBe("open");
    expect(open.payload).toMatchObject({ systemPrompt: "SYS", schema: REFLECTION_SCHEMA, model: "m-test", effort: "high" });
    const turn = backend.calls[1]!.payload as { msg: { text: string } };
    expect(turn.msg.text).toContain("Your verdict: 4/5 — warm glow works");
    expect(turn.msg.text).toContain("What happened: " + pieceStats(rec));
    expect(backend.calls.at(-1)!.kind).toBe("close");
    const snap = await memory.read();
    expect(snap).toMatchObject({ version: 4, pieceCount: 3, notes: "new notes" });
    expect(snap.techniques.map((t) => t.name)).toEqual(["tech-0"]); // tech-1 retired, tech-2 retired in piece
    expect(res.usage?.inputTokens).toBe(7);
    expect(res.error).toBeUndefined();
  });
  it("says 'No verdict.' when none", async () => {
    const backend = new FakeBackend([{ turn: REFLECTION }]);
    await createReflect()({ backend, systemPrompt: "S", record: record({ verdict: null }), pieceTechniques: [], memory: mem0() });
    expect((backend.calls[1]!.payload as { msg: { text: string } }).msg.text).toContain("No verdict.");
  });
  it("truncates notes to 1500", async () => {
    const backend = new FakeBackend([{ turn: { ...REFLECTION, notes: "x".repeat(2000) } }]);
    const memory = mem0();
    await createReflect()({ backend, systemPrompt: "S", record: record(), pieceTechniques: [], memory });
    expect((await memory.read()).notes).toHaveLength(1500);
  });
  it("on backend error keeps notes, still merges techniques, returns error", async () => {
    const backend = new FakeBackend([{ error: "network", message: "boom" }]);
    const memory = mem0();
    const res = await createReflect()({ backend, systemPrompt: "S", record: record(), pieceTechniques: techLibrary(3), memory });
    expect(res).toEqual({ usage: null, error: "boom" });
    const snap = await memory.read();
    expect(snap).toMatchObject({ notes: "old notes", version: 4, pieceCount: 3 });
    expect(snap.techniques.map((t) => t.name)).toEqual(["tech-0", "tech-1"]);
    expect(backend.calls.at(-1)!.kind).toBe("close");
  });
  it("surfaces store failure as error instead of throwing", async () => {
    const backend = new FakeBackend([{ turn: REFLECTION }]);
    const memory = mem0();
    memory.commit = async () => { throw new Error("quota"); };
    const res = await createReflect()({ backend, systemPrompt: "S", record: record(), pieceTechniques: [], memory });
    expect(res.error).toContain("quota");
    expect(backend.calls.at(-1)!.kind).toBe("close");
  });
  it("keeps the stored notes when the returned notes are empty or whitespace", async () => {
    for (const notes of ["", "   \n\t "]) {
      const backend = new FakeBackend([{ turn: { ...REFLECTION, notes } }]);
      const memory = mem0();
      const res = await createReflect()({ backend, systemPrompt: "S", record: record(), pieceTechniques: [], memory });
      expect(res.error).toBeUndefined();
      expect(await memory.read()).toMatchObject({ notes: "old notes", version: 4, pieceCount: 3 });
    }
  });
  it("an abort during the turn interrupts the reflect session, keeps notes, still merges, closes", async () => {
    const backend = new FakeBackend([{ turn: REFLECTION, delayMs: 1_000_000 }]);
    const memory = mem0();
    const ac = new AbortController();
    const p = createReflect()({ backend, systemPrompt: "S", record: record(), pieceTechniques: techLibrary(3), memory, signal: ac.signal });
    for (let i = 0; i < 10 && !backend.calls.some((c) => c.kind === "turn"); i++) await new Promise((r) => setImmediate(r));
    ac.abort(new Error("reflection stopped"));
    const res = await p;
    expect(res).toEqual({ usage: null, error: "reflection stopped" });
    const turnSession = (backend.calls.find((c) => c.kind === "turn")!.payload as { session: unknown }).session;
    expect(backend.calls.find((c) => c.kind === "interrupt")?.payload).toEqual(turnSession);
    const snap = await memory.read();
    expect(snap).toMatchObject({ notes: "old notes", version: 4, pieceCount: 3 });
    expect(snap.techniques.map((t) => t.name)).toEqual(["tech-0", "tech-1"]);
    expect(backend.calls.at(-1)!.kind).toBe("close");
  });
  it("an already-aborted signal skips the AI turn but still commits the technique merge", async () => {
    const backend = new FakeBackend([{ turn: REFLECTION }]);
    const memory = mem0();
    const ac = new AbortController();
    ac.abort(new Error("reflection stopped"));
    const res = await createReflect()({ backend, systemPrompt: "S", record: record(), pieceTechniques: [], memory, signal: ac.signal });
    expect(res.error).toBe("reflection stopped");
    expect(backend.calls.filter((c) => c.kind === "turn")).toHaveLength(0);
    expect(await memory.read()).toMatchObject({ notes: "old notes", pieceCount: 3 });
  });
  it("schema has no $schema key", () => {
    expect(REFLECTION_SCHEMA).not.toHaveProperty("$schema");
  });
});
