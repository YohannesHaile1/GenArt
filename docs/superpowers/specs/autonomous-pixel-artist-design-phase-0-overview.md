# Autonomous Pixel Artist — Design Overview (Phase 0)

Status: Draft · 2026-12-18
Product spec: [docs/specs/autonomous-pixel-artist-spec.md](../../specs/autonomous-pixel-artist-spec.md)

This document is the map. It fixes the architecture, the shared vocabulary, the shared data types, and the phase boundaries. Each phase document (`...-design-phase-N-*.md`) designs one slice in detail and must stay consistent with what is defined here. Where a phase doc and this overview disagree, this overview wins and the phase doc is a bug.

## 1. Architecture at a glance

```text
┌────────────────────────── Browser tab ──────────────────────────┐
│                                                                  │
│  UI (main thread, vanilla TS + DOM)                              │
│   Studio view · Gallery · Memory view · Settings                 │
│        ▲  events (journal, frames, progress)                     │
│        │                                                         │
│  Director (main thread, plain TS, no pixel work)                 │
│   stage loop · budgets · validation · journal · snapshots        │
│        │ ops batches ▼        ▲ results + canvas summary         │
│  Painting Engine (Web Worker)                                    │
│   pixel buffer · op registry · techniques · analysis · encode    │
│        │                                                         │
│  Storage (IndexedDB): pieces, frames, memory                     │
│        │                                                         │
└────────┼─────────────────────────────────────────────────────────┘
         │ HTTP + Server-Sent Events (localhost only)
┌────────▼──────────── Local helper (Node, inside Vite dev server) ┐
│  /api/health · /api/session (start) · /api/turn · /api/stop      │
│  Claude Agent SDK  →  Claude Code binary  →  owner's subscription│
└──────────────────────────────────────────────────────────────────┘
```

Four runtime parts, each with one job:

| Part | Runs in | Owns | Never does |
|---|---|---|---|
| **UI** | main thread | DOM rendering of studio, gallery, memory, settings | pixel math, AI calls |
| **Director** | main thread | the artistic process: stages, rounds, budgets, prompts, decision validation, journal, verdict, memory updates | pixel math, DOM |
| **Painting Engine** | Web Worker | the pixel buffer and everything that touches pixels: operations, techniques, canvas analysis, thumbnail/PNG encoding | AI calls, DOM |
| **Helper** | Node (Vite dev-server middleware) | the Claude session: start, send a turn, stream thoughts back, report usage, stop | pixel work, game logic |

**Intelligence vs execution:** the Director + Helper decide; the Engine executes. The only thing crossing that boundary is data (`OpCall[]` in, `OpResult[]` + `CanvasSummary` out).

## 2. Key technical decisions

| Decision | Choice | Why |
|---|---|---|
| Language / build | TypeScript (strict), Vite | Owner preference; Vite also hosts the helper. |
| UI framework | **None** (vanilla TS + small DOM helpers) | Four screens; a framework adds weight and build complexity without payoff. |
| p5.js | **Not used** | Needs the DOM/main thread; painting must run in a worker. Own seeded PRNG + noise is ~150 lines. |
| Pixel storage | `Float32Array` RGBA, linear-ish 0–1, premultiplied-free | Painterly blending/glow accumulate without banding; 512² × 4 × 4 B = 4 MB, fine. Converted to `Uint8ClampedArray` only for display/encode. |
| Display | Canvas 2D; worker sends `ImageBitmap` (transferable) after each op batch | Zero-copy transfer; no WebGL/WebGPU. |
| Upscale for export | Bicubic-ish (Canvas 2D `imageSmoothingQuality = "high"` on an OffscreenCanvas in the worker) | Smooth painterly upscale, CPU only. |
| AI access | Claude Agent SDK (`@anthropic-ai/claude-agent-sdk`) in the helper, using the machine's Claude Code login | Uses the owner's subscription; no API key. Personal use only (see §7). |
| Helper hosting | Vite plugin (`configureServer` middleware) | One command (`npm run studio`) starts page + helper. |
| Helper ↔ browser | `POST` for commands, Server-Sent Events for the streamed reply | Simple, no websocket library. |
| AI session shape | One Agent SDK session **per piece**, multi-turn via streaming input; all built-in tools disabled | Cached prefix (system prompt + catalog + memory) is paid once per piece; conversation context accumulates naturally. |
| AI output | Structured JSON (`outputFormat: json_schema`) validated again in the Director | Reliable decisions; malformed ones are skipped, never crash. |
| Storage | IndexedDB (via a ~100-line wrapper, no library) | Large binary blobs (frames), works offline, no server. |
| Tests | Vitest (node + jsdom where needed) | Fast, Vite-native. |
| Rust/WASM | Not used unless profiling (Phase 7) proves a hot op needs it | Owner requirement. |

## 3. Glossary (use these words exactly)

- **Piece** — one artwork: prompt, settings, seed, final image, journal, frames, verdict, usage.
- **Round** — one Director↔AI exchange: Director sends context, AI returns one `ArtistTurn`, Engine executes its ops. Budgeted.
- **Stage** — one of `interpret | compose | experiment | evolve | refine`. Declared by the AI each round.
- **Operation (op)** — a built-in, named, parameterised pixel transform in the Engine's registry. Two families: `structure`, `expression`.
- **OpCall** — an instance of an operation with concrete params, as issued by the AI.
- **Technique** — an artist-invented, named recipe: an ordered list of OpCalls with symbolic parameters (§4). Stored in memory.
- **Look** — a round in which the AI receives a downscaled image of the canvas.
- **Canvas summary** — the cheap text/numbers description of the canvas the AI receives in non-look rounds.
- **Frame** — a filmstrip snapshot (small thumbnail + round number + reason).
- **Journal** — the ordered list of `JournalEntry` events for a piece.
- **Verdict** — the artist's self-rating at the end of a piece.
- **Memory** — the artist's persistent self-knowledge: condensed notes + technique library.
- **Budget** — time, rounds, and usage limits for a piece.
- **Helper** — the local Node middleware that talks to Claude.

## 4. Shared data types (canonical)

These live in `src/shared/types.ts` and are imported by every part. Phase docs may add fields but must not rename or contradict these.

```ts
// ---------- geometry ----------
/** Normalised canvas coordinates: 0..1 on both axes, origin top-left. Resolution-independent. */
export interface Point { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }   // normalised
export type Region =
  | { kind: "all" }
  | { kind: "rect"; rect: Rect; feather?: number }                       // feather 0..0.5 (normalised)
  | { kind: "ellipse"; rect: Rect; feather?: number }
  | { kind: "polygon"; points: Point[]; feather?: number };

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
  freshStart?: { reason: string };   // wipe canvas before ops
  finish?: { verdict: Verdict };     // declare the piece finished
}

export interface Verdict { rating: 1 | 2 | 3 | 4 | 5; reason: string }   // 1 = failure, 5 = success

// ---------- techniques ----------
export interface TechniqueDef {
  name: string;                      // kebab-case, unique in memory
  description: string;               // one line
  params: string[];                  // symbolic param names, e.g. ["color", "intensity"]
  steps: OpCall[];                   // params may reference "$color", "$intensity"; region "$region" = caller's region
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
  | { t: number; round: number; kind: "skipped"; reason: string }
  | { t: number; round: number; kind: "look" }
  | { t: number; round: number; kind: "notice"; level: "info" | "warn" | "error"; text: string }
  | { t: number; round: number; kind: "finish"; verdict: Verdict | null; endedBy: EndReason };

export type FrameReason = "interval" | "stage_change" | "fresh_start" | "final";
export type EndReason = "artist" | "time" | "rounds" | "usage" | "user_stop" | "error";

// ---------- settings, budgets, usage ----------
export interface GenerationSettings {
  timeBudgetSec: number;             // 180..300, default 240
  roundBudget: number;               // default 30
  usageBudgetTokens: number;         // default 150_000 (input+output, cache reads weighted 0.1)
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
  usage: Usage;
  durationMs: number;
  rounds: number;
}

export interface MemorySnapshot {
  version: number;                   // increments on every write
  notes: string;                     // condensed self-knowledge, ≤ 1,500 chars
  techniques: TechniqueDef[];        // ≤ 24
  pieceCount: number;
}
```

## 5. End-to-end flow of one piece

1. User submits prompt + settings in the UI → Director `startPiece()`.
2. Director loads `MemorySnapshot`, creates `PieceRecord`, tells Engine `init(size, seed)`, tells Helper `POST /api/session` with system prompt + catalog + memory + prompt.
3. **Round loop** (until finish or a budget ends):
   1. Director builds the round message: round number, budgets remaining, last `OpResult`s, `CanvasSummary`, and — on look rounds — a 256 px JPEG of the canvas.
   2. Helper sends it as the next user turn; streams `thought` text back over SSE as it generates; returns the final `ArtistTurn` JSON + `Usage`.
   3. Director validates the turn (schema, op names, param ranges, technique expansion depth). Invalid ops become `skipped` journal entries.
   4. Director sends the valid `OpCall[]` to the Engine; Engine executes them one by one, posting an `ImageBitmap` after each op so the canvas visibly changes; returns `OpResult[]` + new `CanvasSummary`.
   5. Director appends journal entries, updates progress, takes a frame if due.
4. Finish: final frame, PNG, verdict, `PieceRecord` saved. If the piece is not a rerun, Director runs one **reflection** turn on the same session (cheap, cached) and writes the new `MemorySnapshot`.
5. Helper `POST /api/stop` closes the session.

## 6. Budgets and pacing (CPU, time, usage)

- **Time:** default 240 s, hard ceiling 300 s. Each AI turn ~3–8 s; Engine work per round is targeted at < 300 ms at 256² (< 1 s at 512²). Director tells the AI the remaining time each round; at ≤ 30 s remaining it instructs "final round"; at 300 s it ends the piece (`endedBy: "time"`).
- **Rounds:** default 30.
- **Usage:** weighted tokens = input + output + 0.1 × cache reads + 1.25 × cache writes. Default budget 150 k weighted tokens per piece (well under a session's allowance; tuned in Phase 7). Final round at ≥ 85 %.
- **Look cadence:** a look every 4 rounds, on every stage change, and when `requestLook` was set; max 1 image per round, 256 px JPEG q≈0.7 (~1.5 k tokens).
- **CPU:** all pixel work in one worker; ops are O(pixels) or O(pixels × small k); no per-pixel `postMessage`; one transferable bitmap per op; no full-buffer copies except the explicit "previous" buffer kept for `changedSinceLast` (downsampled 64² only).

## 7. Subscription use

The helper uses the Claude Code login on the owner's machine via the Agent SDK. Anthropic's SDK docs prohibit third-party developers from *offering* claude.ai login in their products; this app is a personal tool used only by the subscription holder on their own machine and is not distributed. The AI access sits behind one interface (`ArtistBackend`, Phase 3) so an API-key backend can replace it if the app is ever shared.

## 8. Phases and dependencies

| # | Document | Delivers | Depends on |
|---|---|---|---|
| 1 | `phase-1-foundation` | Repo scaffold, shared types, worker RPC, seeded RNG/noise, pixel buffer, display loop, IndexedDB wrapper, test harness | — |
| 2 | `phase-2-painting-engine` | Operation registry, structure + expression ops, regions/masks, blend modes, technique expansion, canvas analysis, frame/PNG encoding | 1 |
| 3 | `phase-3-local-helper` | Vite plugin helper, Agent SDK session, SSE streaming, usage/rate-limit reporting, `ArtistBackend` client | 1 |
| 4 | `phase-4-director` | Prompts, round loop, stages, budgets, validation, looks, frames, verdict, fresh start, error pausing | 2, 3 |
| 5 | `phase-5-memory-gallery` | Piece persistence, reflection + condensation, technique library, rerun, export | 4 |
| 6 | `phase-6-studio-ui` | Studio view (journal, filmstrip, progress, header, Stop), gallery, memory view, settings, helper status | 4 (5 for gallery/memory screens) |
| 7 | `phase-7-performance-quality` | Profiling, benchmarks, default tuning, artistic-quality pass on prompts/ops | 1–6 |

Phases 2 and 3 are independent and can be built in parallel. Phase 6 can start against a fake Director event stream as soon as Phase 1 lands.

## 9. Source layout

```text
src/
  shared/        types.ts, schema.ts (op/turn JSON schemas), rng.ts, noise.ts, color.ts
  engine/        worker.ts, buffer.ts, region.ts, blend.ts, registry.ts, ops/structure/*.ts,
                 ops/expression/*.ts, techniques.ts, analysis.ts, encode.ts
  director/      director.ts, prompts.ts, validate.ts, budgets.ts, journal.ts, backend.ts
  storage/       idb.ts, pieces.ts, memory.ts
  ui/            main.ts, studio/*.ts, gallery.ts, memoryView.ts, settings.ts, dom.ts, styles.css
helper/          plugin.ts (Vite plugin), session.ts (Agent SDK), sse.ts
tests/           mirrors src/
```
