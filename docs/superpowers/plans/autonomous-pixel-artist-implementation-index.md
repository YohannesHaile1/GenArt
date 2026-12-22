# Autonomous Pixel Artist — Implementation Plan Index

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Each task lives in its own file (listed below); read this index first, then your task file, then the design doc it cites.

**Goal:** A personal, browser-based studio where an autonomous Claude-driven artist paints legible, painterly pictures on a CPU pixel engine in 3–5 minutes, with a live journal, filmstrip, persistent memory and gallery.

**Architecture:** Four parts: UI (main thread, vanilla TS), Director (main thread, the creative loop), Painting Engine (Web Worker, Float32 pixel buffer + operation registry), Helper (Vite dev-server middleware running the Claude Agent SDK on the owner's subscription). Only data crosses the decide/execute boundary: `OpCall[]` in, `OpResult[]` + `CanvasSummary` out.

**Tech Stack:** TypeScript 5 (strict), Vite 6+, Vitest, jsdom, fake-indexeddb, `@types/node`, `@anthropic-ai/claude-agent-sdk`, Canvas 2D / OffscreenCanvas, IndexedDB. No UI framework, no p5.js, no WebGL/WebGPU.

**Spec:** [docs/specs/autonomous-pixel-artist-spec.md](../../specs/autonomous-pixel-artist-spec.md)
**Design:** [docs/superpowers/specs/](../specs/) — `phase-0-overview` is canonical for types, glossary and budgets.

## Global Constraints

- Node ≥ 20; `npm run studio` is the only command the owner runs (starts page + helper, opens browser).
- CPU only: no WebGL, WebGPU, or GPU-specific APIs. All pixel work runs in the Web Worker (or in-process in tests); the main thread never loops over pixels.
- Pixel buffer: `Float32Array` RGBA, linear light, 0..1. Canvas sizes 256 (default) or 512. Export 512 or 1024 (default), smooth upscaling.
- Coordinates everything the AI reads/writes: integer canvas units **0–100**, origin top-left.
- Painterly look: every edge-producing op anti-aliases; no op produces hard pixel-art edges.
- Time budget default 240 s, adjustable 180–300 s; **300 s active time is a hard ceiling**. Round budget default 20. Usage budget default 150 000 weighted tokens; `weighted = input + output + 0.1 × cacheRead + 1.25 × cacheWrite` (implemented only in `src/director/budgets.ts`). Final round when time ≤ 30 s, 1 round left, or weighted usage ≥ 85 %.
- ≤ 8 ops per round; ≤ 3 `high`-cost ops per round; thought ≤ 240 chars; polygons 3–40 points; techniques ≤ 8 steps, depth ≤ 3, ≤ 16 expanded ops, library ≤ 24, names kebab-case ≤ 32 chars; memory notes ≤ 1 500 chars.
- AI: Claude Agent SDK on the owner's Claude Code login; **never** read or require `ANTHROPIC_API_KEY` (strip it from the child env). Default model `claude-sonnet-5-5`, effort `low`. Helper binds `127.0.0.1` only.
- Automated tests never call the real AI. Live tests run only via `npm run test:live`.
- Dependencies limited to the Tech Stack line plus `tsx` (dev, for scripts). Any other dependency requires a note in the task explaining why.
- Shared types live only in `src/shared/types.ts` and match overview §4 exactly; tasks may add fields there only where their plan says so.
- Commit after every task with a conventional message ending in the attribution line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **AI returns junk or partial JSON** (wrong op names, strings for numbers, missing fields, coordinates outside 0–100, 200-point polygons): the round must degrade to skipped entries with reasons and the piece continues — owned by P4-T1 (validate tests) and P2-T1 (engine param clamping tests).
2. **Usage limit or helper/network failure mid-piece:** painting pauses with a readable message (and reset time when known), the canvas and journal are kept, Retry resumes (reusing the session if it still exists, otherwise reopening one and catching the artist up), End saves the piece — owned by P4-T4 tests with `FakeBackend` scripted errors, P3-T2 error-mapping tests, and P3-T4 (404 → `aborted`).
3. **Closing or reloading the tab mid-piece:** the piece appears in the gallery marked interrupted with its journal up to the last round — owned by P5-T1 recovery test.
4. **The 5-minute ceiling under a slow AI** (each turn 20 s): the piece ends at 300 s active time via interrupt, never later, and is saved — owned by P4-T4 fake-clock test.
5. **Many pieces / big storage** (50+ pieces, quota errors): gallery list loads from `pieceMeta` without journals; quota failure shows a notice instead of crashing — owned by P5-T1 (quota error test) and P6-T4 (gallery uses meta list).

## Tasks and dependencies

| Task | File | Depends on |
|---|---|---|
| P1-T1 Scaffold & shared types | `...-phase-1-task-1.md` | — |
| P1-T2 RNG, noise, color | `...-phase-1-task-2.md` | P1-T1 |
| P1-T3 Pixel buffer & scratch pool | `...-phase-1-task-3.md` | P1-T2 |
| P1-T4 Engine core, clients, worker, canvas view | `...-phase-1-task-4.md` | P1-T3 |
| P1-T5 ArtistBackend interface & FakeBackend | `...-phase-1-task-5.md` | P1-T1 |
| P1-T6 IndexedDB wrapper | `...-phase-1-task-6.md` | P1-T1 |
| P2-T1 Registry, params, regions, blend, execute | `...-phase-2-task-1.md` | P1-T4 |
| P2-T2 Structure ops A (sky, light, terrain, haze, shape, depth, reflection) | `...-phase-2-task-2.md` | P2-T1 |
| P2-T3 Structure ops B (freeform, stroke, growth, blobs, scatter) | `...-phase-2-task-3.md` | P2-T1 |
| P2-T4 Expression ops A (color & texture) | `...-phase-2-task-4.md` | P2-T1 |
| P2-T5 Expression ops B (filters & distortions) | `...-phase-2-task-5.md` | P2-T1 |
| P2-T6 Techniques & high-cost cap | `...-phase-2-task-6.md` | P2-T1 |
| P2-T7 Analysis, encoding, worker wiring | `...-phase-2-task-7.md` | P2-T6 |
| P3-T1 Agent SDK spike (live) | `...-phase-3-task-1.md` | P1-T1 |
| P3-T2 Helper pure utilities (SSE, extractor, origin, errors) | `...-phase-3-task-2.md` | P1-T5 |
| P3-T3 Session manager & Vite plugin | `...-phase-3-task-3.md` | P3-T1, P3-T2 |
| P3-T4 HelperBackend client & live test | `...-phase-3-task-4.md` | P1-T5, P3-T3 |
| P4-T1 Stores, budgets, turn schema, validation | `...-phase-4-task-1.md` | P1-T5, P2-T1 |
| P4-T2 Prompts | `...-phase-4-task-2.md` | P4-T1, P2-T7 |
| P4-T3 Director round loop | `...-phase-4-task-3.md` | P4-T2, P2-T2..T7 |
| P4-T4 Pause, stop, hard stop, verdict, reflect hook | `...-phase-4-task-4.md` | P4-T3 |
| P5-T1 IndexedDB PieceStore & MemoryStore | `...-phase-5-task-1.md` | P1-T6, P4-T1 |
| P5-T2 Reflection & memory merge | `...-phase-5-task-2.md` | P4-T4 |
| P5-T3 Export & rerun | `...-phase-5-task-3.md` | P5-T1, P5-T2, P4-T4, P3-T4, P2-T7 |
| P6-T1 App shell, router, styles, settings, helper status | `...-phase-6-task-1.md` | P1-T5 |
| P6-T2 Studio idle, header, stage meter, canvas | `...-phase-6-task-2.md` | P6-T1, P4-T3, P5-T3 |
| P6-T3 Journal, filmstrip, overlays, live wiring | `...-phase-6-task-3.md` | P6-T2, P4-T4 |
| P6-T4 Gallery, piece detail, memory view | `...-phase-6-task-4.md` | P6-T3, P5-T3 |
| P7-T1 Engine benchmarks & optimisation | `...-phase-7-task-1.md` | P2-T2..T7 |
| P7-T2 Live tuning, quality pass, robustness | `...-phase-7-task-2.md` | all |

`...` = `autonomous-pixel-artist-implementation`. Parallel waves: {P1-T2, P1-T5, P1-T6, P3-T1} after P1-T1; {P3-T2, P6-T1} after P1-T5; {P2-T2..T6} after P2-T1 (P2-T6 edits `core.ts`; P2-T2..T5 must not); P3 runs alongside P2.

## Shared contracts introduced by plans (beyond overview §4)

These names are fixed here so tasks can be implemented independently.

```ts
// src/shared/rng.ts
export interface Rng { next(): number; int(lo: number, hi: number): number; range(lo: number, hi: number): number; pick<T>(a: readonly T[]): T; fork(offset: number): Rng }
export function createRng(seed: number): Rng;

// src/shared/noise.ts
export interface Noise2D { noise(x: number, y: number): number; fbm(x: number, y: number, octaves?: number, lacunarity?: number, gain?: number): number }
export function createNoise(rng: Rng): Noise2D;

// src/shared/color.ts
export type LinearColor = [number, number, number];
export function hexToLinear(hex: string): LinearColor;   export function linearToHex(c: LinearColor): string;
export function linearToOklab(c: LinearColor): [number, number, number]; export function oklabToLinear(lab: [number, number, number]): LinearColor;
export function oklabToOklch(lab: [number, number, number]): [number, number, number]; export function oklchToOklab(lch: [number, number, number]): [number, number, number];
export function mixOklab(a: LinearColor, b: LinearColor, t: number): LinearColor;
export function srgbEncode(v: number): number; export function srgbDecode(v: number): number;

// src/engine/buffer.ts
export interface PixelBuffer { width: number; height: number; data: Float32Array }
export function createBuffer(w: number, h: number): PixelBuffer;
export function clearBuffer(b: PixelBuffer, c: LinearColor, a?: number): void;
export function toRGBA8(b: PixelBuffer, out: Uint8ClampedArray): void;
export function downsample(b: PixelBuffer, size: number): PixelBuffer;
export class ScratchPool { constructor(w: number, h: number); layer(): Float32Array; mask(): Float32Array; temp(i: number): Float32Array }

// src/engine/core.ts
export interface RunOpsRequest { round: number; calls: OpCall[]; palette: Color[]; techniques: TechniqueDef[] }
export interface RunOpsResult { results: OpResult[]; summary: CanvasSummary }
export class EngineCore {
  constructor(opts: { size: 256 | 512; seed: number; onFrame?: (buf: PixelBuffer) => void });
  readonly buf: PixelBuffer;
  runOps(req: RunOpsRequest): RunOpsResult;
  summary(): CanvasSummary;
  fresh(color: Color): void;
}

// src/engine/encode.ts  (browser only) — bitmap is SYNCHRONOUS (OffscreenCanvas.transferToImageBitmap) so the worker posts a frame from inside onFrame, once per op
export interface Encoder { bitmap(b: PixelBuffer): ImageBitmap; jpeg(b: PixelBuffer, size: number, quality: number): Promise<Blob>; png(b: PixelBuffer, size: number): Promise<Blob> }

// src/director/engineClient.ts (interface only; InProcessEngineClient lives in src/director/inProcessEngineClient.ts so the main bundle never imports the engine)
export interface EngineClient {
  init(o: { size: 256 | 512; seed: number }): Promise<void>;
  runOps(r: RunOpsRequest): Promise<RunOpsResult>;
  snapshot(o: { size: number; format: "jpeg" | "png"; quality?: number }): Promise<Blob>;
  exportPng(o: { size: number }): Promise<Blob>;
  summary(): Promise<CanvasSummary>;
  fresh(o: { color: Color }): Promise<void>;
  onFrame(cb: (bmp: ImageBitmap | null) => void): void;   // null in Node (in-process) clients
  dispose(): void;
}

// src/director/backend.ts
export type BackendErrorCode = "not_logged_in" | "usage_limit" | "network" | "model_unavailable" | "bad_output" | "interrupted" | "aborted" | "internal" | "helper_down";
export class BackendError extends Error { constructor(public code: BackendErrorCode, message: string, public resetsAt?: number) }
export interface HealthStatus { ok: boolean; loggedIn: boolean; authMode: "subscription" | "api_key" | "unknown"; models: string[]; sdkVersion?: string; detail?: string }
export interface SessionRef { id: string }
export interface ArtistBackend {
  health(): Promise<HealthStatus>;
  open(o: { model: string; effort: Effort; systemPrompt: string; schema: object }): Promise<SessionRef>;
  turn(s: SessionRef, msg: { text: string; image?: string /* raw base64 JPEG, NO data: prefix */ }, onThought: (delta: string) => void): Promise<{ turn: unknown; usage: Usage /* this turn only, not cumulative */ }>;
  interrupt(s: SessionRef): Promise<void>;
  close(s: SessionRef): Promise<void>;
}

// src/director/clock.ts
export interface Clock { now(): number; sleep(ms: number): Promise<void> }
export const realClock: Clock;
export class FakeClock implements Clock { advance(ms: number): void }

// src/director/errorMessages.ts (imported by both helper/ and src/)
export const ERROR_MESSAGES: Record<BackendErrorCode, string>;
```

Conventions: `JournalEntry.t` = ms since piece start (active + paused wall time). `frameId` and `finalImageId` are the **full blob keys** (`piece/<id>/frame/<n>.jpg`, `piece/<id>/final.png`).
