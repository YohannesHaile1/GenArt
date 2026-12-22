// ---------- geometry ----------
/** Canvas units: 0..100 on both axes (integers expected, decimals tolerated), origin top-left. Resolution-independent. */
export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }   // canvas units
export type Region =
  | { kind: "all" }
  | { kind: "rect"; rect: Rect; feather?: number }                       // feather in canvas units, 0..50
  | { kind: "ellipse"; rect: Rect; feather?: number }
  | { kind: "polygon"; points: Point[]; feather?: number };            // 3..40 points

export type Color = string;          // "#rrggbb"
export type Stage = "interpret" | "compose" | "experiment" | "evolve" | "refine";

// ---------- operations ----------
export interface OpCall {
  op: string;                        // registry name, e.g. "sky_gradient", or "technique:<name>"
  region?: Region;                   // default { kind: "all" }
  params: Record<string, unknown>;   // validated by the op's schema
  opacity?: number;                  // 0..1, default 1
  blend?: BlendMode;                 // default "normal"
  seedOffset?: number;               // varies randomness without changing the piece seed
}
export type BlendMode = "normal" | "multiply" | "screen" | "overlay" | "soft_light" | "add" | "lighten" | "darken";

export interface OpResult {
  index: number;                     // position in the batch
  ok: boolean;
  error?: string;                    // validation or runtime message, shown in journal
  ms: number;                        // execution time
}

// ---------- AI turn (what the AI returns each round) ----------
export interface ArtistTurn {
  stage: Stage;
  thought: string;                   // 1–2 sentences, shown in journal
  palette?: Color[];                 // set/replace palette (2–8 colors)
  ops: OpCall[];                     // 0..8 per round
  defineTechniques?: TechniqueDef[]; // new or updated techniques
  retireTechniques?: string[];
  requestLook?: boolean;             // ask to see the canvas next round
  changeDirection?: { reason: string }; // abandoning/changing the concept (canvas kept)
  freshStart?: { reason: string };   // wipe canvas before ops (implies a direction change)
  finish?: { verdict: Verdict };     // declare the piece finished
}

export interface Verdict { rating: 1 | 2 | 3 | 4 | 5; reason: string }   // 1 = failure, 5 = success

// ---------- techniques ----------
export interface TechniqueDef {
  name: string;                      // kebab-case, ≤ 32 chars, unique in memory
  description: string;               // one line
  params: string[];                  // symbolic param names, e.g. ["color", "intensity"]
  steps: TechniqueStep[];            // ≤ 8
}
export interface TechniqueStep {
  op: string;                        // built-in op or "technique:<name>"
  region?: Region | "$region" | { relative: Rect };  // "$region" = caller's region; relative = rect within caller's region bbox (0..100)
  params: Record<string, unknown>;   // any value may be the string "$<paramName>"
  opacity?: number | string;
  blend?: BlendMode;
  seedOffset?: number;
}

// ---------- canvas summary (Engine → Director → AI) ----------
export interface CanvasSummary {
  meanLuma: number;                  // 0..1
  contrast: number;                  // luma std-dev
  dominant: { color: Color; share: number }[];   // top 5
  grid: { busy: number; luma: number; hue: Color }[][]; // 4×4 cells, busy = edge energy 0..1
  emptiness: number;                 // share of low-detail area
  changedSinceLast: number;          // 0..1 mean abs diff vs previous summary
}

// ---------- journal ----------
export type JournalEntry =
  | { t: number; round: number; kind: "thought"; stage: Stage; text: string }
  | { t: number; round: number; kind: "palette"; colors: Color[] }
  | { t: number; round: number; kind: "op"; call: OpCall; result: OpResult }
  | { t: number; round: number; kind: "stage"; from: Stage | null; to: Stage }
  | { t: number; round: number; kind: "frame"; frameId: string; reason: FrameReason }
  | { t: number; round: number; kind: "technique"; action: "defined" | "retired" | "used"; name: string }
  | { t: number; round: number; kind: "fresh_start"; reason: string }
  | { t: number; round: number; kind: "direction_change"; reason: string }
  | { t: number; round: number; kind: "skipped"; reason: string }
  | { t: number; round: number; kind: "look" }
  | { t: number; round: number; kind: "notice"; level: "info" | "warn" | "error"; text: string }
  | { t: number; round: number; kind: "finish"; verdict: Verdict | null; endedBy: EndReason };

export type FrameReason = "interval" | "stage_change" | "direction_change" | "fresh_start" | "final";
export type EndReason = "in_progress" | "artist" | "time" | "rounds" | "usage" | "user_stop" | "error";

// ---------- settings, budgets, usage ----------
export interface GenerationSettings {
  timeBudgetSec: number;             // 180..300, default 240
  roundBudget: number;               // default 20 (time is normally the binding budget)
  usageBudgetTokens: number;         // default 150_000 weighted tokens — formula in §6, implemented once in director/budgets.ts
  canvasSize: 256 | 512;             // default 256
  exportSize: 512 | 1024;            // default 1024
  snapshotEvery: number;             // default 5
  model: string;                     // default "claude-sonnet-5-5" (speed for the 3–5 min target; tuned in Phase 7)
  effort: Effort;                    // default "low"
  seed: number;                      // uint32
}
export type Effort = "low" | "medium" | "high";

export interface Usage { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number }

// ---------- persistence ----------
export interface PieceRecord {
  id: string;                        // ulid
  createdAt: number;
  prompt: string;
  settings: GenerationSettings;
  memorySnapshot: MemorySnapshot;    // memory as it was at start
  isRerunOf?: string;
  journal: JournalEntry[];
  frameIds: string[];
  finalImageId: string | null;       // blob key (PNG at canvas size)
  verdict: Verdict | null;
  endedBy: EndReason;
  usage: Usage;                      // includes the reflection session
  durationMs: number;
  rounds: number;
}

export interface MemorySnapshot {
  version: number;                   // increments on every write
  notes: string;                     // condensed self-knowledge, ≤ 1,500 chars
  techniques: TechniqueDef[];        // ≤ 24
  pieceCount: number;
}

// ---------- defaults ----------
export const DEFAULT_SETTINGS: Omit<GenerationSettings, "seed"> = {
  timeBudgetSec: 240,
  roundBudget: 20,
  usageBudgetTokens: 150_000,
  canvasSize: 256,
  exportSize: 1024,
  snapshotEvery: 5,
  model: "claude-sonnet-5-5",
  effort: "medium",
};

export const STAGES: readonly Stage[] = ["interpret", "compose", "experiment", "evolve", "refine"];
