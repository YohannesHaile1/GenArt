import { afterEach, describe, expect, it, vi } from "vitest";
import "../../src/engine/ops";
import { getOp, listOps } from "../../src/engine/registry";
import { buildCatchUpMessage, buildRoundMessage, buildSystemPrompt, catalogLine, compositionNudge, KEEP_PAINTING, KEEP_PAINTING_ROUNDS, KEEP_PAINTING_TIME_SEC, type RoundInfo } from "../../src/director/prompts";
import type { MemorySnapshot, TechniqueDef } from "../../src/shared/types";

const mem: MemorySnapshot = { version: 0, notes: "", techniques: [], pieceCount: 0 };
const tech: TechniqueDef = { name: "ember-bloom", description: "warm glow", params: ["color", "size"], steps: [{ op: "glow", params: {} }] };
const sys = (memory: MemorySnapshot = mem, prompt = "a lighthouse at dusk") => buildSystemPrompt({ prompt, memory, ops: listOps() });

describe("buildSystemPrompt", () => {
  afterEach(() => vi.useRealTimers());
  it("is byte-identical across calls and times", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2020-01-01T00:00:00Z"));
    const a = sys();
    vi.setSystemTime(new Date("2031-07-09T12:34:56Z"));
    expect(sys()).toBe(a);
  });
  it("contains every op and the request verbatim", () => {
    const s = sys(mem, "weird <b> & 'quotes'\nline2");
    for (const o of listOps()) expect(s).toContain(o.name);
    expect(s).toContain("<request>\nweird <b> & 'quotes'\nline2\n</request>");
  });
  it("has headings in order", () => {
    const s = sys();
    const hs = ["# Who you are", "# How you work", "# Rules for every reply", "# Coordinates", "# Your operations", "# Your techniques", "# Notes to yourself from past pieces", "# The request"];
    let at = -1;
    for (const h of hs) { const i = s.indexOf(h); expect(i, h).toBeGreaterThan(at); at = i; }
    expect(s.indexOf("Structure")).toBeLessThan(s.indexOf("Expression"));
  });
  it("memory sections", () => {
    expect(sys()).toContain("(This is your first piece.)");
    expect(sys()).toContain("(none yet)");
    const s = sys({ version: 3, notes: "NOTE-XYZ", techniques: [tech], pieceCount: 4 });
    expect(s).toContain("NOTE-XYZ");
    expect(s).toContain("You have painted 4 pieces.");
    expect(s).toContain("ember-bloom — warm glow — color, size");
    expect(s).not.toContain("(This is your first piece.)");
  });
  it("key content points", () => {
    const s = sys();
    expect(s).toContain("A viewer must be able to understand what the piece depicts. Surreal and strange are welcome; pure abstraction is not.");
    for (const st of ["interpret", "compose", "experiment", "evolve", "refine", "changeDirection", "freshStart", "FINAL ROUND", "finish", "$region", "relative", "defineTechniques", "technique:"]) expect(s).toContain(st);
  });
  it("pins param conventions and limits", () => {
    const s = sys();
    for (const t of ["gradientTo", "total transition width", "colors[] with 0 or 1 entries", "stops[] list of {color,pos} with pos 0–100", "point {x,y}", "rect {x,y,w,h}", "plain colors", "opacity", "requestLook costs usage"]) expect(s).toContain(t);
    for (const t of ["3–40 points", "steps (≤8)", "depth ≤3", "≤16 expanded ops", "≤4 defineTechniques", "≤24 techniques", "≤1500 chars"]) expect(s).toContain(t);
  });
  it("no colour-list param is labelled stops", () => {
    for (const o of listOps()) for (const [k, d] of Object.entries(o.params)) {
      const line = catalogLine(o).split(" | ")[1]?.split("; ").find((x) => x.startsWith(`${k}: `)) ?? "";
      if (d.type === "colors") expect(line, o.name).toMatch(/: colors\[\]/);
      if (d.type === "stops") expect(line, o.name).toMatch(/: stops\[\]/);
    }
    expect(catalogLine(getOp("palette_map")!)).not.toMatch(/: stops\b(?!\[)/);
  });
  it("is compact", () => { expect(sys().length / 4).toBeLessThan(6000); });
  it("is compact with the seed's composition line", () => {
    expect(buildSystemPrompt({ prompt: "a lighthouse at dusk", memory: mem, ops: listOps(), seed: 123456 }).length / 4).toBeLessThan(6000);
  });
});

describe("compositionNudge (seeded variety)", () => {
  const withSeed = (seed: number): string => buildSystemPrompt({ prompt: "a lighthouse at dusk", memory: mem, ops: listOps(), seed });
  it("is one line, deterministic for a seed, and appears in the system prompt", () => {
    const a = compositionNudge(42);
    expect(a).toBe(compositionNudge(42));
    expect(a).not.toContain("\n");
    expect(a.length).toBeGreaterThan(20);
    expect(withSeed(42)).toContain(a);
    expect(withSeed(42)).toBe(withSeed(42));
  });
  it("names a viewpoint, a subject placement and a light direction", () => {
    const a = compositionNudge(7);
    expect(a).toMatch(/viewpoint/i);
    expect(a).toMatch(/subject/i);
    expect(a).toMatch(/light/i);
  });
  it("varies across seeds", () => {
    const seeds = [0, 1, 2, 3, 7, 42, 99, 1000, 12345, 2 ** 31 - 1, 3_000_000_000, 4_294_967_295, 555, 8080, 31337, 271828];
    const lines = new Set(seeds.map(compositionNudge));
    expect(lines.size).toBeGreaterThanOrEqual(12);
    const prompts = new Set(seeds.map(withSeed));
    expect(prompts.size).toBe(lines.size);
    // consecutive seeds (the UI's usual step) also differ
    let diff = 0;
    for (let s = 100; s < 120; s++) if (compositionNudge(s) !== compositionNudge(s + 1)) diff++;
    expect(diff).toBeGreaterThanOrEqual(16);
  });
  it("leaves the prompt unchanged when no seed is given", () => {
    expect(sys()).not.toMatch(/Composition nudge/);
  });
});

describe("catalogLine", () => {
  it("fill", () => {
    const f = getOp("fill")!;
    expect(catalogLine(f)).toBe(`fill (structure, low): ${f.summary} | color: color =#000000`);
  });
  it("covers ranges, enums, lists", () => {
    const shape = catalogLine(getOp("shape")!);
    expect(shape).toMatch(/kind: circle\|ellipse\|rect\|rounded_rect\|triangle =circle/);
    expect(shape).toMatch(/: number \d+(\.\d+)?–\d+/);
  });
});

const base: RoundInfo = { round: 7, stage: "compose", timeLeftSec: 182, roundsLeft: 13, usagePct: 31,
  lastCalls: [{ op: "sky_gradient", params: {} }, { op: "terrain_layer", params: {} }, { op: "freeform", params: {} }],
  lastResults: [{ index: 0, ok: true, ms: 6 }, { index: 1, ok: true, ms: 22 }, { index: 2, ok: false, error: "needs ≥3 points", ms: 1 }],
  skipped: ["unknown op: sparkle"], summaryText: "<summary>", look: true, isFinal: true };

describe("buildRoundMessage", () => {
  it("exact example", () => {
    expect(buildRoundMessage(base)).toBe([
      "ROUND 7 · stage so far: compose · time left 182s · rounds left 13 · usage 31%",
      "RESULTS r6: 1 ok sky_gradient 6ms | 2 ok terrain_layer 22ms | 3 ERR freeform: needs ≥3 points",
      "SKIPPED: unknown op: sparkle",
      "CANVAS: <summary>",
      "LOOK: the current canvas is attached.",
      "FINAL ROUND: finish now with your verdict.",
    ].join("\n"));
  });
  it("omits absent parts", () => {
    const m = buildRoundMessage({ ...base, look: false, isFinal: false, skipped: [], summaryText: null, lastResults: [], lastCalls: [], stage: null });
    expect(m).toBe(`ROUND 7 · time left 182s · rounds left 13 · usage 31%\n${KEEP_PAINTING}`);
  });
  it("keep-painting line only while both time and rounds are plentiful, never on round 1 or a final round", () => {
    const m = (o: Partial<RoundInfo>): string => buildRoundMessage({ ...base, look: false, isFinal: false, skipped: [], summaryText: null, lastResults: [], lastCalls: [], stage: null, ...o });
    expect(m({ timeLeftSec: KEEP_PAINTING_TIME_SEC + 1, roundsLeft: KEEP_PAINTING_ROUNDS + 1 })).toContain(KEEP_PAINTING);
    expect(m({ timeLeftSec: KEEP_PAINTING_TIME_SEC, roundsLeft: 13 })).not.toContain(KEEP_PAINTING);
    expect(m({ timeLeftSec: 182, roundsLeft: KEEP_PAINTING_ROUNDS })).not.toContain(KEEP_PAINTING);
    expect(m({ round: 1 })).not.toContain(KEEP_PAINTING);
    expect(m({ isFinal: true })).not.toContain(KEEP_PAINTING);
  });
  it("notes", () => {
    expect(buildRoundMessage({ ...base, notes: ["N1"], look: false, isFinal: false })).toContain("\nN1\n");
  });
  it("round 1", () => {
    const m = buildRoundMessage({ round: 1, stage: null, timeLeftSec: 240, roundsLeft: 20, usagePct: 0, lastCalls: [], lastResults: [], skipped: [], summaryText: null, look: false, isFinal: false });
    expect(m).toBe("ROUND 1 · time left 240s · rounds left 20 · usage 0%\nThe canvas is empty (black). Interpret the request: choose a palette, state your intent, and start composing.");
  });
});

describe("buildCatchUpMessage", () => {
  it("layout", () => {
    expect(buildCatchUpMessage({ stages: ["interpret", "compose"], palette: ["#112233", "#445566"], lastThoughts: ["a", "b"], techniques: [tech] })).toBe([
      "The conversation was restarted. Here is where the piece stands.",
      "Stages so far: interpret, compose",
      "Palette: p0=#112233, p1=#445566",
      "Your last thoughts: a | b",
      "Techniques you defined: ember-bloom",
    ].join("\n"));
  });
  it("handles empties", () => {
    const m = buildCatchUpMessage({ stages: [], palette: [], lastThoughts: [], techniques: [] });
    expect(m).toContain("Stages so far: (none)");
    expect(m).toContain("Techniques you defined: (none)");
  });
});
