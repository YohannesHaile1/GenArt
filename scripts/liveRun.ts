// Headless live harness (P7-T2). SPENDS REAL SUBSCRIPTION USAGE in `piece` mode.
// Runs one piece per process through the real helper plugin, director and CPU engine, with a fresh
// fake-indexeddb (so memory starts empty unless --carry is used inside one process).
//
//   npx tsx scripts/liveRun.ts piece --prompt 1 --label p1-base [--seed N] [--canvas 512]
//        [--model M] [--effort low|medium|high] [--kill-helper-at R] [--out <dir>]
//   npx tsx scripts/liveRun.ts list50        (no model calls: gallery list timing)
//   npx tsx scripts/liveRun.ts recover       (no model calls: interrupted-piece recovery with FakeBackend)
//
// Logs only metrics, verdicts, thoughts/op names and error codes: never account details.
import "fake-indexeddb/auto";
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { AddressInfo } from "node:net";
import { createServer, type ViteDevServer } from "vite";
import jpeg from "jpeg-js";
import { artistHelper } from "../helper/plugin";
import { HelperBackend } from "../src/director/helperBackend";
import { FakeBackend } from "../src/director/fakeBackend";
import type { ArtistBackend } from "../src/director/backend";
import { InProcessEngineClient } from "../src/director/inProcessEngineClient";
import type { EngineClient } from "../src/director/engineClient";
import type { DirectorEvent } from "../src/director/director";
import { weightedUsage } from "../src/director/budgets";
import { createServices } from "../src/app/services";
import { downsample, toRGBA8, type PixelBuffer } from "../src/engine/buffer";
import type { Encoder } from "../src/engine/encode";
import { DEFAULT_SETTINGS, type Effort, type GenerationSettings, type PieceRecord, type Usage } from "../src/shared/types";

export const REFERENCE_PROMPTS = [
  "Create a surreal, dreamlike landscape with strange organic structures, deep blues, glowing pinks, and unexpected patterns. Make it feel mysterious and slightly alien.",
  "A fox reading a book by lamplight in a dark forest.",
  "A lighthouse on a cliff during a violent storm at night.",
  "A quiet kitchen at dawn, sunlight through a window onto a table with a bowl of fruit.",
  "A lone figure in a red coat walking through a snowy city street.",
] as const;

// ---------- args ----------
const argv = process.argv.slice(2);
const mode = argv[0] && !argv[0].startsWith("--") ? argv[0] : "piece";
function arg(name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 ? argv[i + 1] : undefined;
}

// ---------- Node encoder ----------
function rgba(b: PixelBuffer, size: number): { data: Uint8ClampedArray; w: number; h: number } {
  const src = size < b.width ? downsample(b, size) : b;
  const data = new Uint8ClampedArray(src.width * src.height * 4);
  toRGBA8(src, data);
  return { data, w: src.width, h: src.height };
}

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of buf) c = (CRC[(c ^ x) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, body: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  const tb = Buffer.concat([Buffer.from(type, "ascii"), Buffer.from(body)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(tb));
  return Buffer.concat([len, tb, crc]);
}
export function encodePng(data: Uint8ClampedArray, w: number, h: number): Buffer {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(data.buffer, data.byteOffset + y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", new Uint8Array())]);
}

let lastCanvas: PixelBuffer | null = null;
const nodeEncoder: Partial<Encoder> = {
  async jpeg(b, size, quality) {
    lastCanvas = b;
    const { data, w, h } = rgba(b, size);
    const out = jpeg.encode({ data: Buffer.from(data.buffer, data.byteOffset, data.byteLength), width: w, height: h }, Math.round(quality * 100));
    return new Blob([new Uint8Array(out.data)], { type: "image/jpeg" });
  },
  async png(b, size) {
    lastCanvas = b;
    const { data, w, h } = rgba(b, Math.min(size, b.width));
    return new Blob([new Uint8Array(encodePng(data, w, h))], { type: "image/png" });
  },
};

// ---------- helper server ----------
async function startHelper(port = 0): Promise<{ server: ViteDevServer; port: number }> {
  const server = await createServer({
    configFile: false,
    logLevel: "silent",
    plugins: [artistHelper()],
    server: { port, host: "127.0.0.1", ws: false, strictPort: port !== 0 },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await server.listen();
  return { server, port: (server.httpServer!.address() as AddressInfo).port };
}

// ---------- metrics wrappers ----------
interface TurnLog { round: number; ms: number; usage: Usage; afterFinish: boolean; error?: string }

function timedBackend(inner: ArtistBackend, state: { round: number; finished: boolean }, log: TurnLog[], beforeTurn?: (round: number) => Promise<void>): ArtistBackend {
  return {
    health: () => inner.health(),
    open: (o) => inner.open(o),
    interrupt: (s) => inner.interrupt(s),
    close: (s) => inner.close(s),
    async turn(s, msg, onThought) {
      const round = state.round + 1;
      if (beforeTurn && !state.finished) await beforeTurn(round);
      const t0 = performance.now();
      try {
        const r = await inner.turn(s, msg, onThought);
        log.push({ round, ms: Math.round(performance.now() - t0), usage: r.usage, afterFinish: state.finished });
        return r;
      } catch (e) {
        const code = (e as { code?: string }).code ?? "internal";
        log.push({ round, ms: Math.round(performance.now() - t0), usage: { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 }, afterFinish: state.finished, error: code });
        throw e;
      }
    },
  };
}

function timedEngine(inner: EngineClient, engineMs: Map<number, number>): EngineClient {
  return {
    init: (o) => inner.init(o),
    async runOps(r) {
      const t0 = performance.now();
      const res = await inner.runOps(r);
      engineMs.set(r.round, (engineMs.get(r.round) ?? 0) + (performance.now() - t0));
      return res;
    },
    snapshot: (o) => inner.snapshot(o),
    exportPng: (o) => inner.exportPng(o),
    summary: (o) => inner.summary(o),
    fresh: (o) => inner.fresh(o),
    onFrame: (cb) => inner.onFrame(cb),
    dispose: () => inner.dispose(),
  };
}

// ---------- piece mode ----------
async function pieceMode(): Promise<void> {
  const pIdx = Number(arg("prompt") ?? "1");
  const prompt = arg("text") ?? REFERENCE_PROMPTS[pIdx - 1];
  if (!prompt) throw new Error("bad --prompt");
  const label = arg("label") ?? `p${pIdx}`;
  const outDir = arg("out") ?? join(tmpdir(), "pixel-artist-live-runs");
  const killAt = arg("kill-helper-at") ? Number(arg("kill-helper-at")) : null;
  mkdirSync(outDir, { recursive: true });
  mkdirSync("docs/perf/thumbs", { recursive: true });

  let helper = await startHelper();
  const port = helper.port;
  const state = { round: 0, finished: false };
  const turns: TurnLog[] = [];
  const engineMs = new Map<number, number>();
  const killLog: string[] = [];
  let killed = false;
  const beforeTurn = killAt === null ? undefined : async (round: number) => {
    if (killed || round !== killAt) return;
    killed = true;
    await helper.server.close();
    killLog.push(`helper closed before round ${round} turn`);
  };
  const backend = timedBackend(new HelperBackend({ baseUrl: `http://127.0.0.1:${port}` }), state, turns, beforeTurn);
  const services = await createServices({
    backend,
    engineFactory: () => timedEngine(new InProcessEngineClient({ encoder: nodeEncoder }), engineMs),
    upscale: async (png) => png,
  });
  const settings: GenerationSettings = {
    ...DEFAULT_SETTINGS,
    seed: Number(arg("seed") ?? 1234),
    ...(arg("canvas") ? { canvasSize: Number(arg("canvas")) as 256 | 512 } : {}),
    ...(arg("model") ? { model: arg("model")! } : {}),
    ...(arg("effort") ? { effort: arg("effort") as Effort } : {}),
  };
  const t0 = performance.now();
  const handle = services.newDirector().start({ prompt, settings });
  const pauses: string[] = [];
  const ev = (type: string, fn: (d: DirectorEvent) => void): void =>
    handle.events.addEventListener(type, (e) => fn((e as CustomEvent<DirectorEvent>).detail));
  ev("progress", (d) => { if (d.type === "progress") state.round = d.round; });
  ev("journal", (d) => {
    if (d.type !== "journal") return;
    const j = d.entry;
    if (j.kind === "finish") state.finished = true;
    if (j.kind === "thought") process.stdout.write(`  r${j.round} [${j.stage}] ${j.text}\n`);
    if (j.kind === "op") process.stdout.write(`     ${j.result.ok ? "ok " : "ERR"} ${j.call.op} ${j.result.ok ? "" : j.result.error ?? ""}\n`);
    if (j.kind === "skipped") process.stdout.write(`     SKIPPED ${j.reason}\n`);
    if (j.kind === "look") process.stdout.write(`     (look)\n`);
  });
  ev("paused", (d) => {
    if (d.type !== "paused") return;
    pauses.push(`${d.code}: ${d.message}`);
    process.stdout.write(`  PAUSED code=${d.code} message="${d.message}"\n`);
    if (killAt !== null && d.code === "helper_down") {
      void (async () => {
        await new Promise((r) => setTimeout(r, 2000));
        helper = await startHelper(port);
        killLog.push(`helper restarted on same port; paused with ${d.code} ("${d.message}"); retry sent`);
        handle.retry();
      })();
    } else {
      handle.end();
    }
  });

  const rec: PieceRecord = await handle.done;
  const wallMs = performance.now() - t0;
  await helper.server.close();

  const pieceTurns = turns.filter((t) => !t.afterFinish && !t.error);
  const after2 = pieceTurns.filter((t) => t.round > 2);
  const sum = (f: (u: Usage) => number, l: TurnLog[]): number => l.reduce((a, t) => a + f(t.usage), 0);
  const cr = sum((u) => u.cacheReadTokens, after2);
  const denom = sum((u) => u.inputTokens + u.cacheReadTokens + u.cacheWriteTokens, after2);
  const pieceUsage = pieceTurns.reduce<Usage>((a, t) => ({
    inputTokens: a.inputTokens + t.usage.inputTokens, outputTokens: a.outputTokens + t.usage.outputTokens,
    cacheReadTokens: a.cacheReadTokens + t.usage.cacheReadTokens, cacheWriteTokens: a.cacheWriteTokens + t.usage.cacheWriteTokens,
  }), { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });
  const ops = rec.journal.filter((j) => j.kind === "op");
  const okOps = ops.filter((j) => j.kind === "op" && j.result.ok).length;
  const looks = rec.journal.filter((j) => j.kind === "look").length;
  const skipped = rec.journal.filter((j) => j.kind === "skipped").length;
  const stages = rec.journal.filter((j) => j.kind === "stage").map((j) => (j.kind === "stage" ? j.to : ""));
  const metrics = {
    label, prompt: pIdx, seed: settings.seed, canvas: settings.canvasSize, model: settings.model, effort: settings.effort,
    durationSec: +(rec.durationMs / 1000).toFixed(1), wallSec: +(wallMs / 1000).toFixed(1),
    rounds: rec.rounds, endedBy: rec.endedBy, verdict: rec.verdict?.rating ?? null, verdictReason: rec.verdict?.reason ?? null,
    weightedPiece: Math.round(weightedUsage(pieceUsage)), weightedTotalInclReflect: Math.round(weightedUsage(rec.usage)),
    budget: settings.usageBudgetTokens, usagePct: +((weightedUsage(pieceUsage) / settings.usageBudgetTokens) * 100).toFixed(1),
    outputTokens: pieceUsage.outputTokens,
    cacheShareAfterR2: denom > 0 ? +((cr / denom) * 100).toFixed(1) : null,
    avgAiMs: pieceTurns.length ? Math.round(pieceTurns.reduce((a, t) => a + t.ms, 0) / pieceTurns.length) : null,
    maxAiMs: Math.max(0, ...pieceTurns.map((t) => t.ms)),
    maxEngineMs: Math.round(Math.max(0, ...engineMs.values())),
    turns: pieceTurns.length, ops: ops.length, okOps, looks, skipped, stages: stages.join(">"), pauses, killLog,
  };
  const thumb = lastCanvas ? rgba(lastCanvas, settings.canvasSize) : null;
  if (thumb) writeFileSync(join("docs/perf/thumbs", `${label}.png`), encodePng(thumb.data, thumb.w, thumb.h));
  writeFileSync(join(outDir, `${label}.json`), JSON.stringify({ metrics, perTurn: turns, engineMs: [...engineMs], journal: rec.journal.filter((j) => j.kind !== "frame") }, null, 1));
  console.log("METRICS " + JSON.stringify(metrics));
}

// ---------- list50 mode ----------
async function list50Mode(): Promise<void> {
  const services = await createServices({ backend: new FakeBackend([]), engineFactory: () => new InProcessEngineClient(), upscale: async (p) => p });
  const journal: PieceRecord["journal"] = [];
  for (let r = 1; r <= 14; r++) {
    journal.push({ t: r, round: r, kind: "thought", stage: "evolve", text: "x".repeat(200) });
    for (let k = 0; k < 6; k++) journal.push({ t: r, round: r, kind: "op", call: { op: "glow", params: { color: "#ff00aa", radius: 10 } }, result: { index: k, ok: true, ms: 5 } });
    journal.push({ t: r, round: r, kind: "frame", frameId: `f${r}`, reason: "interval" });
  }
  for (let i = 0; i < 50; i++) {
    const id = `piece-${String(i).padStart(2, "0")}`;
    await services.pieces.create({
      id, createdAt: 1_700_000_000_000 + i * 1000, prompt: REFERENCE_PROMPTS[i % 5]!, settings: { ...DEFAULT_SETTINGS, seed: i },
      memorySnapshot: { version: 1, notes: "n".repeat(1500), techniques: [], pieceCount: i }, journal, frameIds: journal.filter((j) => j.kind === "frame").map((j) => (j.kind === "frame" ? j.frameId : "")),
      finalImageId: null, verdict: { rating: 3, reason: "ok" }, endedBy: "artist", usage: { inputTokens: 100, outputTokens: 5000, cacheReadTokens: 90000, cacheWriteTokens: 8000 }, durationMs: 220_000, rounds: 14,
    });
  }
  const times: number[] = [];
  for (let k = 0; k < 5; k++) {
    const t0 = performance.now();
    const l = await services.pieces.list();
    times.push(performance.now() - t0);
    if (l.length !== 50) throw new Error(`expected 50, got ${l.length}`);
  }
  console.log(`LIST50 ms: ${times.map((t) => t.toFixed(1)).join(", ")} (first = cold)`);
}

// ---------- recover mode ----------
async function recoverMode(): Promise<void> {
  const turn = { stage: "compose", thought: "Blocking in.", palette: ["#102040", "#e05090"], ops: [{ op: "sky_gradient", params: {} }] };
  const services = await createServices({ backend: new FakeBackend(() => ({ turn, delayMs: 50 })), engineFactory: () => new InProcessEngineClient(), upscale: async (p) => p });
  const h = services.newDirector().start({ prompt: "test", settings: { ...DEFAULT_SETTINGS, seed: 1 } });
  await new Promise<void>((resolve) => h.events.addEventListener("progress", (e) => { if ((e as CustomEvent<DirectorEvent>).detail.type === "progress" && (e as CustomEvent<{ round: number }>).detail.round >= 2) resolve(); }));
  // "Reload": abandon the running piece (its store writes stop mattering), open fresh services on the same DB.
  const fresh = await createServices({ backend: new FakeBackend([]), engineFactory: () => new InProcessEngineClient(), upscale: async (p) => p });
  const before = (await fresh.pieces.list()).map((m) => m.endedBy);
  const n = await fresh.pieces.recoverInterrupted();
  const after = (await fresh.pieces.list()).map((m) => m.endedBy);
  console.log(`RECOVER before=${before.join(",")} recovered=${n} after=${after.join(",")}`);
  h.stop();
  await h.done;
}

const run = mode === "list50" ? list50Mode : mode === "recover" ? recoverMode : pieceMode;
run().then(() => process.exit(0), (e: unknown) => {
  console.error("FAILED", e instanceof Error ? e.message : String(e));
  process.exit(1);
});
