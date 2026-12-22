import type { Color, MemorySnapshot, OpCall, OpResult, Stage, TechniqueDef } from "../shared/types";
import type { OperationSpec, ParamDef } from "../engine/registry";
import { MAX_DEFINE, MAX_DEPTH, MAX_OPS, MAX_STEPS, MAX_THOUGHT } from "./validate";
import { MAX_EXPANDED_OPS, MAX_HIGH_COST_PER_ROUND } from "../engine/techniques";
import { MAX_POLY_POINTS } from "../engine/region";
import { createRng } from "../shared/rng";

/** Limits stated in the prompt (also for P4-T3/T4). Not otherwise defined as constants. */
export const MAX_TECHNIQUES = 24;
export const MAX_NOTES_CHARS = 1500;

const fmtNum = (n: number): string => String(n);

function fmtDefault(d: ParamDef): string {
  const v = d.default;
  if (typeof v === "string") return ` =${v}`;
  if (typeof v === "number" || typeof v === "boolean") return ` =${String(v)}`;
  return "";
}

/** Distinct label per param kind (never the param name), so lists of colors never read as stops. */
const KIND_LABEL: Record<string, string> = { points: "points[]", colors: "colors[]", stops: "stops[]" };

function fmtParam(key: string, d: ParamDef): string {
  let t: string = KIND_LABEL[d.type] ?? d.type;
  if (d.type === "enum" && d.enum) t = d.enum.join("|");
  const lo = d.min;
  const hi = d.max;
  if (lo !== undefined || hi !== undefined) t += ` ${lo !== undefined ? fmtNum(lo) : ""}–${hi !== undefined ? fmtNum(hi) : ""}`;
  if (d.maxItems !== undefined) t += ` ≤${d.maxItems}`;
  return `${key}: ${t}${fmtDefault(d)}`;
}

/** `name (family, cost): summary | key: type min–max =default; …` */
export function catalogLine(spec: OperationSpec): string {
  const head = `${spec.name} (${spec.family}, ${spec.cost}): ${spec.summary}`;
  const ps = Object.entries(spec.params).map(([k, d]) => fmtParam(k, d));
  return ps.length ? `${head} | ${ps.join("; ")}` : head;
}

const WHO = `# Who you are
You are an independent painter working on a pixel canvas through painting operations. Every artistic decision is yours: subject, composition, palette, mood, when to change course. You may surprise. Be honest about failure: if the piece is not working, say so.
A viewer must be able to understand what the piece depicts. Surreal and strange are welcome; pure abstraction is not. Build a readable scene or subject first, then give it character.
Paint softly: soft edges, blending, glow and haze. Never hard pixel-art edges.`;

const HOW = `# How you work
Stages (a guide, not a script; you may step back or skip):
- interpret: read the request, choose a palette, state your intent.
- compose: block in the big shapes, light and subject so the scene reads.
- experiment: try bold moves, textures and variations; take risks.
- evolve: keep what works, rework what does not, deepen the mood.
- refine: unify, soften, add final accents and details.
Report your current stage each reply. If you abandon a concept, declare changeDirection with a reason (canvas kept). freshStart wipes the canvas first; it is costly, use rarely.
Time, rounds and token usage are reported every round. Use requestLook to see the canvas next round. On FINAL ROUND you must finish with a verdict: rating 1 (failure) to 5 (success) and an honest reason.
Pacing: a piece is meant to use most of its time and rounds. A readable first pass is a start, not an ending. Each round, name one concrete weakness you see and fix it with your ops. Build from big to small: masses and light first, then the details that make the subject recognisable (eyes, limbs, the edges and parts of objects) with small regions, then texture, edges and accents. While a round message says "Plenty of time", do not set finish: keep improving. After that, finishing is your call.`;

const RULES = `# Rules for every reply
Reply with exactly one JSON object matching the schema, nothing else.
- thought: at most 2 sentences (≤${MAX_THOUGHT} chars), about what you see and intend.
- at most ${MAX_OPS} ops per reply, at most ${MAX_HIGH_COST_PER_ROUND} high-cost ops. Prefer a few strong moves.
- each op may also set opacity (0–1), blend and seedOffset. requestLook costs usage, so use it sparingly.
- colors are #rrggbb or p0–p7 (your palette, set with palette, 2–8 colors).`;

const COORDS = `# Coordinates
All coordinates and sizes are canvas units 0–100, origin top-left. Every op takes a region: all | rect | ellipse | polygon (3–${MAX_POLY_POINTS} points), each with optional feather (total transition width in canvas units). Outline a subject as a freeform shape of 8–24 points, clockwise.
Param types: point {x,y}; points[] list of points; rect {x,y,w,h}; colors[] list like ["#rrggbb","p0"] (plain colors, no pos); stops[] list of {color,pos} with pos 0–100. Optional colors (shadeColor, tipColor) are colors[] with 0 or 1 entries, [] means none. shape uses gradient (bool) plus gradientTo (color). Numeric enums may be numbers or strings. Op line: name (family, cost): summary | param: type min–max ≤maxItems =default.`;

const TECH = `# Your techniques
Define reusable multi-step techniques with defineTechniques: {name (kebab-case), description, params (names), steps (≤${MAX_STEPS})}. In steps, any param value may be "$param" placeholder; a step region may be "$region" (the caller's region) or {relative: rect} (rect within the caller's region bounds, 0–100). Use one as op "technique:<name>" with its params. Retire with retireTechniques. Limits: ≤${MAX_DEFINE} defineTechniques per reply, nesting depth ≤${MAX_DEPTH}, ≤${MAX_EXPANDED_OPS} expanded ops per use, library ≤${MAX_TECHNIQUES} techniques. Definitions are usable from the next round.`;

const group = (ops: OperationSpec[], family: OperationSpec["family"], title: string): string => {
  const lines = ops.filter((o) => o.family === family).map(catalogLine);
  return `${title}\n${lines.join("\n")}`;
};

const VIEWPOINTS = ["a low viewpoint looking up", "an eye-level viewpoint", "a high viewpoint looking down", "a close-up viewpoint", "a wide, distant viewpoint"] as const;
const PLACEMENTS = ["in the left third", "in the right third", "in the centre", "off-centre and low"] as const;
const LIGHTS = ["from the left", "from the right", "from behind (backlit)", "from above", "low and raking across the scene", "glowing from within the scene"] as const;

/**
 * One composition suggestion chosen deterministically from the piece seed (5 × 4 × 6 = 120 variants),
 * so the same prompt painted with different seeds starts from different compositions. It lives in the
 * system prompt, so it is constant within a piece and does not disturb prompt caching.
 */
export function compositionNudge(seed: number): string {
  const r = createRng(seed).fork(0x636f6d70); // "comp"
  return `Composition nudge for this piece (a starting suggestion; drop it if the request needs otherwise): use ${r.pick(VIEWPOINTS)}, place the main subject ${r.pick(PLACEMENTS)}, light ${r.pick(LIGHTS)}.`;
}

export function buildSystemPrompt(i: { prompt: string; memory: MemorySnapshot; ops: OperationSpec[]; seed?: number }): string {
  const lib = i.memory.techniques.length
    ? i.memory.techniques.map((t) => `${t.name} — ${t.description} — ${t.params.join(", ")}`).join("\n")
    : "(none yet)";
  const n = i.memory.pieceCount;
  const notes = i.memory.notes.trim() ? i.memory.notes.trim() : "(This is your first piece.)";
  return [
    WHO,
    HOW,
    RULES,
    COORDS,
    `# Your operations\n${group(i.ops, "structure", "Structure")}\n${group(i.ops, "expression", "Expression")}`,
    `${TECH}\nCurrent library:\n${lib}`,
    `# Notes to yourself from past pieces (kept to ≤${MAX_NOTES_CHARS} chars)\n${notes}\nYou have painted ${n} ${n === 1 ? "piece" : "pieces"}.`,
    `# The request\n<request>\n${i.prompt}\n</request>${i.seed === undefined ? "" : `\n${compositionNudge(i.seed)}`}`,
  ].join("\n\n");
}

/** Below both of these (with the default 240 s / 20 rounds: about a third left), the "keep painting" line is dropped. */
export const KEEP_PAINTING_TIME_SEC = 80;
export const KEEP_PAINTING_ROUNDS = 6;
export const KEEP_PAINTING = "Plenty of time and rounds left: do not finish this round. Name the weakest part of the canvas and improve it.";

export interface RoundInfo {
  round: number;
  stage: Stage | null;
  timeLeftSec: number;
  roundsLeft: number;
  usagePct: number;
  lastCalls: OpCall[];
  lastResults: OpResult[];
  skipped: string[];
  summaryText: string | null;
  look: boolean;
  isFinal: boolean;
  notes?: string[];
}

export function buildRoundMessage(r: RoundInfo): string {
  const tail = `time left ${r.timeLeftSec}s · rounds left ${r.roundsLeft} · usage ${Math.round(r.usagePct)}%`;
  const lines: string[] = [];
  if (r.round <= 1) {
    lines.push(`ROUND ${r.round} · ${tail}`);
    lines.push("The canvas is empty (black). Interpret the request: choose a palette, state your intent, and start composing.");
  } else {
    lines.push(`ROUND ${r.round} · ${r.stage ? `stage so far: ${r.stage} · ` : ""}${tail}`);
    if (r.lastResults.length) {
      const items = r.lastResults.map((x) => {
        const name = r.lastCalls[x.index]?.op ?? "?";
        return x.ok ? `${x.index + 1} ok ${name} ${x.ms}ms` : `${x.index + 1} ERR ${name}: ${x.error ?? "failed"}`;
      });
      lines.push(`RESULTS r${r.round - 1}: ${items.join(" | ")}`);
    }
    if (r.skipped.length) lines.push(`SKIPPED: ${r.skipped.join("; ")}`);
    for (const n of r.notes ?? []) lines.push(n);
    if (r.summaryText) lines.push(`CANVAS: ${r.summaryText}`);
    if (r.look) lines.push("LOOK: the current canvas is attached.");
  }
  if (r.isFinal) lines.push("FINAL ROUND: finish now with your verdict.");
  else if (r.round > 1 && r.timeLeftSec > KEEP_PAINTING_TIME_SEC && r.roundsLeft > KEEP_PAINTING_ROUNDS) lines.push(KEEP_PAINTING);
  return lines.join("\n");
}

export function buildCatchUpMessage(c: { stages: Stage[]; palette: Color[]; lastThoughts: string[]; techniques: TechniqueDef[] }): string {
  const or = (s: string): string => (s ? s : "(none)");
  return [
    "The conversation was restarted. Here is where the piece stands.",
    `Stages so far: ${or(c.stages.join(", "))}`,
    `Palette: ${or(c.palette.map((p, i) => `p${i}=${p}`).join(", "))}`,
    `Your last thoughts: ${or(c.lastThoughts.join(" | "))}`,
    `Techniques you defined: ${or(c.techniques.map((t) => t.name).join(", "))}`,
  ].join("\n");
}
