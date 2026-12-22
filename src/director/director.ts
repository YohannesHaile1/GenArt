import "../engine/ops"; // registers the op catalog so listOps() can feed validation and the system prompt
import { listOps } from "../engine/registry";
import { describe } from "../engine/analysis";
import type {
  ArtistTurn, Color, EndReason, FrameReason, GenerationSettings, MemorySnapshot, OpCall, OpResult,
  PieceRecord, Stage, TechniqueDef, Usage, Verdict,
} from "../shared/types";
import type { ArtistBackend, SessionRef } from "./backend";
import { Budgets, weightedUsage, ZERO_USAGE } from "./budgets";
import { realClock, type Clock } from "./clock";
import type { EngineClient } from "./engineClient";
import { newId } from "./ids";
import { Journal } from "./journal";
import { buildRoundMessage, buildSystemPrompt, MAX_TECHNIQUES } from "./prompts";
import { ARTIST_TURN_SCHEMA } from "./schema";
import { EMPTY_MEMORY, type MemoryStore, type PieceStore } from "./stores";
import { validateTurn, type ValidationCtx } from "./validate";

// ---------- public API ----------

export type ReflectFn = (ctx: {
  backend: ArtistBackend;
  systemPrompt: string;
  record: PieceRecord;
  pieceTechniques: TechniqueDef[];
  memory: MemoryStore;
}) => Promise<{ usage: Usage | null; error?: string }>;

export type DirectorEvent =
  | { type: "journal"; entry: PieceRecord["journal"][number] }
  | { type: "thought_delta"; round: number; text: string }
  | {
      type: "progress";
      stage: Stage;
      round: number;
      /** Active time (paused time excluded). */
      elapsedMs: number;
      usage: Usage;
      weightedUsage: number;
      usagePct: number;
      budgets: GenerationSettings;
    }
  | { type: "frame"; frameId: string; blob: Blob; round: number; reason: FrameReason }
  | { type: "paused"; code: string; message: string; resetsAt?: number }
  | { type: "canvas"; bitmap: ImageBitmap }
  | { type: "ended"; record: PieceRecord };

export interface PieceHandle {
  /** DirectorEvent stream: each event is a CustomEvent whose `type` is the event's type and `detail` the DirectorEvent. */
  events: EventTarget;
  stop(): void;
  retry(): void;
  end(): void;
  done: Promise<PieceRecord>;
}

export interface DirectorDeps {
  engine: EngineClient;
  backend: ArtistBackend;
  store: PieceStore;
  memory: MemoryStore;
  reflect?: ReflectFn;
  clock?: Clock;
}

export interface StartInput {
  prompt: string;
  settings: GenerationSettings;
  rerunOf?: string;
}

// ---------- constants ----------

const LOOK_EVERY = 4;
const LOOK_SNAPSHOT = { size: 256, format: "jpeg", quality: 0.7 } as const;
const FRAME_SNAPSHOT = { size: 128, format: "jpeg", quality: 0.75 } as const;
const PROGRESS_THROTTLE_MS = 250; // ≤ 4 progress events per second from thought deltas
const TECH_PREFIX = "technique:";
const FALLBACK_BG: Color = "#000000";
// Mirrors budgets.ts isFinal() thresholds, only to name the reason a final round ended the piece.
const FINAL_USAGE_PCT = 85;
const FINAL_TIME_MS = 30_000;

export const repairMessage = (error: string): string =>
  `Your last reply could not be used: ${error}. Reply again with one valid JSON object.`;

const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** Raw base64 (no data: prefix): FileReader in the browser, Buffer via blob.arrayBuffer() in Node. */
export async function blobToBase64(blob: Blob): Promise<string> {
  if (typeof FileReader !== "undefined") {
    const url = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error ?? new Error("could not read image"));
      r.readAsDataURL(blob);
    });
    return url.slice(url.indexOf(",") + 1);
  }
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const NodeBuffer = (globalThis as { Buffer?: { from(b: Uint8Array): { toString(enc: "base64"): string } } }).Buffer;
  if (NodeBuffer) return NodeBuffer.from(bytes).toString("base64");
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---------- Director ----------

export class Director {
  private current: PieceRun | null = null;
  private frameHooked = false;

  constructor(private readonly deps: DirectorDeps) {}

  /** Returns synchronously; painting starts on a microtask. */
  start(input: StartInput): PieceHandle {
    if (!this.frameHooked) {
      this.frameHooked = true;
      // Engine clients have no unsubscribe, so hook once and route frames to the current piece.
      this.deps.engine.onFrame((bmp) => {
        if (bmp) this.current?.emit({ type: "canvas", bitmap: bmp });
      });
    }
    const run = new PieceRun(this.deps, input);
    this.current = run;
    return run.handle;
  }
}

interface Outcome { endedBy: EndReason; verdict: Verdict | null }

/** One piece: the round loop of design phase 4 §4 and finishing (§6). */
class PieceRun {
  readonly handle: PieceHandle;
  private readonly events = new EventTarget();
  private readonly clock: Clock;
  private readonly settings: GenerationSettings;
  private readonly id = newId();
  private readonly journal: Journal;
  private readonly budgets: Budgets;
  private record!: PieceRecord;
  private session: SessionRef | null = null;

  private stage: Stage | null = null;
  private palette: Color[] = [];
  private pieceTechniques: TechniqueDef[] = [];
  private readonly lastUsed = new Map<string, number>();
  private readonly frameIds: string[] = [];
  private frameSeq = 0;
  private lastRound = 0;
  private stopRequested = false;
  private lastThoughtProgress = -Infinity;
  private readonly noticed = new Set<string>();

  constructor(
    private readonly deps: DirectorDeps,
    private readonly input: StartInput,
  ) {
    this.clock = deps.clock ?? realClock;
    this.settings = { ...input.settings };
    this.journal = new Journal((entry) => this.emit({ type: "journal", entry }), this.clock);
    this.budgets = new Budgets(this.settings, this.clock);
    const done = Promise.resolve().then(() => this.run());
    this.handle = {
      events: this.events,
      // Happy-path stop: honoured at the next round boundary. Interrupt/pause/retry/end arrive in P4-T4.
      stop: () => { this.stopRequested = true; },
      retry: () => {},
      end: () => {},
      done,
    };
  }

  emit(ev: DirectorEvent): void {
    this.events.dispatchEvent(new CustomEvent(ev.type, { detail: ev }));
  }

  private async run(): Promise<PieceRecord> {
    let outcome: Outcome;
    try {
      outcome = await this.paint();
    } catch (e) {
      this.journal.add(this.lastRound, { kind: "notice", level: "error", text: errText(e) });
      outcome = { endedBy: "error", verdict: null };
    }
    return this.finish(outcome);
  }

  // ---------- setup + loop ----------

  private async loadMemory(): Promise<MemorySnapshot> {
    const { rerunOf } = this.input;
    if (rerunOf !== undefined) {
      try {
        const orig = await this.deps.store.get(rerunOf);
        if (orig) return structuredClone(orig.memorySnapshot);
        this.notice("warn", `rerun source ${rerunOf} not found; using current memory`);
      } catch (e) {
        this.notice("warn", `Could not load the original piece: ${errText(e)}`);
      }
    }
    try {
      return await this.deps.memory.read();
    } catch (e) {
      this.notice("warn", `Could not read memory: ${errText(e)}`);
      return structuredClone(EMPTY_MEMORY);
    }
  }

  private async paint(): Promise<Outcome> {
    const { engine, backend, store } = this.deps;
    const s = this.settings;
    const memory = await this.loadMemory();
    this.record = {
      id: this.id,
      createdAt: this.clock.now(),
      prompt: this.input.prompt,
      settings: s,
      memorySnapshot: memory,
      journal: [],
      frameIds: [],
      finalImageId: null,
      verdict: null,
      endedBy: "in_progress",
      usage: { ...ZERO_USAGE },
      durationMs: 0,
      rounds: 0,
    };
    if (this.input.rerunOf !== undefined) this.record.isRerunOf = this.input.rerunOf;
    await this.save("piece", () => store.create(structuredClone({ ...this.record, journal: [...this.journal.entries] })));

    await engine.init({ size: s.canvasSize, seed: s.seed });
    const ops = listOps();
    const opNames: ReadonlySet<string> = new Set(ops.map((o) => o.name));
    const systemPrompt = buildSystemPrompt({ prompt: this.input.prompt, memory, ops });
    this.pieceTechniques = structuredClone(memory.techniques);

    this.budgets.start(); // active time runs from the first backend call
    this.session = await backend.open({ model: s.model, effort: s.effort, systemPrompt, schema: ARTIST_TURN_SCHEMA });

    let lastCalls: OpCall[] = [];
    let lastResults: OpResult[] = [];
    let skippedNext: string[] = [];
    let changedLast = false;
    let lookRequested = false;

    for (let round = 1; ; round++) {
      if (this.stopRequested) return { endedBy: "user_stop", verdict: null };
      const hard = this.budgets.hardStop();
      if (hard) return { endedBy: hard, verdict: null };
      const isFinal = this.budgets.isFinal();
      const look = round > 1 && (round % LOOK_EVERY === 1 || changedLast || lookRequested || isFinal);

      let summaryText: string | null = null;
      if (round > 1) {
        const { summary, hasBaseline } = await engine.summary(look ? { markLook: true } : undefined);
        summaryText = describe(summary, hasBaseline);
      }
      let image: string | undefined;
      if (look) {
        image = await blobToBase64(await engine.snapshot(LOOK_SNAPSHOT));
        this.journal.add(round, { kind: "look" });
      }
      const text = buildRoundMessage({
        round,
        stage: this.stage,
        timeLeftSec: Math.max(0, Math.round(this.budgets.timeLeftMs() / 1000)),
        roundsLeft: Math.max(0, s.roundBudget - this.budgets.roundsUsed),
        usagePct: this.budgets.usagePct(),
        lastCalls,
        lastResults,
        skipped: skippedNext,
        summaryText,
        look,
        isFinal,
      });

      const ctx: ValidationCtx = { opNames, techniques: this.pieceTechniques };
      const first = validateTurn(await this.ask(round, image === undefined ? { text } : { text, image }), ctx);
      const v = "error" in first ? validateTurn(await this.ask(round, { text: repairMessage(first.error) }), ctx) : first;

      let turn: ArtistTurn | null = null;
      let results: OpResult[] = [];
      let frameReason: FrameReason | null = null;
      if ("error" in v) {
        this.journal.add(round, { kind: "skipped", reason: `reply could not be used: ${v.error}` });
        skippedNext = [`your reply could not be used (${v.error})`];
        lastCalls = [];
        changedLast = false;
        lookRequested = false;
      } else {
        turn = v.turn;
        for (const reason of v.skipped) this.journal.add(round, { kind: "skipped", reason });
        const r = await this.applyTurn(round, turn);
        results = r.results;
        frameReason = r.frameReason;
        skippedNext = v.skipped;
        lastCalls = turn.ops;
        changedLast = r.stageChanged || turn.changeDirection !== undefined || turn.freshStart !== undefined;
        lookRequested = turn.requestLook === true;
      }
      lastResults = results;

      this.budgets.completeRound();
      this.lastRound = round;
      const endedBy: EndReason | null = turn?.finish ? "artist" : (isFinal || this.budgets.hardStop()) ? this.budgetReason() : null;
      // The final frame replaces any interval/stage/direction frame of the last round.
      if (frameReason && !endedBy) await this.frame(round, frameReason);
      const pending = this.journal.drainUnflushed();
      if (pending.length) await this.save("journal", () => store.appendJournal(this.id, pending));
      this.progress(round);
      if (endedBy) return { endedBy, verdict: turn?.finish?.verdict ?? null };
    }
  }

  /** Which budget ended the piece (after a final round, or on a hard stop). */
  private budgetReason(): EndReason {
    const hard = this.budgets.hardStop();
    if (hard) return hard;
    // Final round without a hard stop: usage ≥ 85 % or time ≤ 30 s (1-round-left is a hard "rounds" stop by now).
    if (this.budgets.usagePct() >= FINAL_USAGE_PCT) return "usage";
    return this.budgets.timeLeftMs() <= FINAL_TIME_MS ? "time" : "rounds";
  }

  private async ask(round: number, msg: { text: string; image?: string }): Promise<unknown> {
    if (!this.session) throw new Error("no painting session");
    const r = await this.deps.backend.turn(this.session, msg, (delta) => this.onThought(round, delta));
    this.budgets.add(r.usage);
    return r.turn;
  }

  private onThought(round: number, text: string): void {
    this.emit({ type: "thought_delta", round, text });
    const now = this.clock.now();
    if (now - this.lastThoughtProgress >= PROGRESS_THROTTLE_MS) {
      this.lastThoughtProgress = now;
      this.progress(round);
    }
  }

  private async applyTurn(round: number, turn: ArtistTurn): Promise<{ results: OpResult[]; stageChanged: boolean; frameReason: FrameReason | null }> {
    const { engine } = this.deps;
    const j = this.journal;
    j.add(round, { kind: "thought", stage: turn.stage, text: turn.thought });
    const stageChanged = turn.stage !== this.stage;
    if (stageChanged) {
      j.add(round, { kind: "stage", from: this.stage, to: turn.stage });
      this.stage = turn.stage;
    }
    if (turn.palette) {
      this.palette = [...turn.palette];
      j.add(round, { kind: "palette", colors: [...turn.palette] });
    }
    if (turn.changeDirection) j.add(round, { kind: "direction_change", reason: turn.changeDirection.reason });
    if (turn.freshStart) j.add(round, { kind: "fresh_start", reason: turn.freshStart.reason });

    // This round's ops run against the library as it was; definitions/retirements apply from the next round.
    const runLib = this.pieceTechniques;
    const usedNames = turn.ops.filter((c) => c.op.startsWith(TECH_PREFIX)).map((c) => c.op.slice(TECH_PREFIX.length));
    for (const name of usedNames) this.lastUsed.set(name, round);
    this.applyTechniques(round, turn);

    if (turn.freshStart) {
      const bg = this.palette[0] ?? (await engine.summary()).summary.dominant[0]?.color ?? FALLBACK_BG;
      await engine.fresh({ color: bg });
      await this.frame(round, "fresh_start");
    }

    let results: OpResult[] = [];
    if (turn.ops.length) {
      results = (await engine.runOps({ round, calls: turn.ops, palette: [...this.palette], techniques: runLib })).results;
    }
    turn.ops.forEach((call, i) => {
      const result = results.find((r) => r.index === i) ?? { index: i, ok: false, error: "no result", ms: 0 };
      j.add(round, { kind: "op", call, result });
      if (call.op.startsWith(TECH_PREFIX)) j.add(round, { kind: "technique", action: "used", name: call.op.slice(TECH_PREFIX.length) });
    });

    let frameReason: FrameReason | null = null;
    const every = this.settings.snapshotEvery;
    if (turn.changeDirection && !turn.freshStart) frameReason = "direction_change";
    else if (round > 1 && stageChanged) frameReason = "stage_change";
    else if (round > 1 && every > 0 && round % every === 0) frameReason = "interval";
    return { results, stageChanged, frameReason };
  }

  private applyTechniques(round: number, turn: ArtistTurn): void {
    let lib = [...this.pieceTechniques];
    for (const name of turn.retireTechniques ?? []) {
      const i = lib.findIndex((t) => t.name === name);
      if (i < 0) continue; // unknown names are tolerated
      lib.splice(i, 1);
      this.journal.add(round, { kind: "technique", action: "retired", name });
    }
    const defined = new Set<string>();
    for (const def of turn.defineTechniques ?? []) {
      const i = lib.findIndex((t) => t.name === def.name);
      if (i >= 0) lib[i] = def;
      else lib.push(def);
      defined.add(def.name);
      this.journal.add(round, { kind: "technique", action: "defined", name: def.name });
    }
    while (lib.length > MAX_TECHNIQUES) {
      // Least-recently-used first; never-used count as oldest; ties go to the oldest library entry.
      let victim: TechniqueDef | undefined;
      let best = Infinity;
      for (const t of lib) {
        if (defined.has(t.name)) continue;
        const used = this.lastUsed.get(t.name) ?? -1;
        if (used < best) { best = used; victim = t; }
      }
      if (!victim) break;
      const name = victim.name;
      lib = lib.filter((t) => t !== victim);
      this.journal.add(round, { kind: "notice", level: "info", text: `retired ${name} to make room` });
      this.journal.add(round, { kind: "technique", action: "retired", name });
    }
    this.pieceTechniques = lib;
  }

  // ---------- frames, storage, progress ----------

  private async frame(round: number, reason: FrameReason): Promise<void> {
    let blob: Blob;
    try {
      blob = await this.deps.engine.snapshot(FRAME_SNAPSHOT);
    } catch (e) {
      this.notice("warn", `Could not take a frame: ${errText(e)}`, round);
      return;
    }
    const frameId = `piece/${this.id}/frame/${this.frameSeq++}.jpg`;
    if (await this.save("frame", () => this.deps.store.putBlob(frameId, blob), round)) {
      this.frameIds.push(frameId);
      this.journal.add(round, { kind: "frame", frameId, reason });
    }
    this.emit({ type: "frame", frameId, blob, round, reason });
  }

  /** Storage failures never stop painting: report once per kind+message as a warn notice. */
  private async save(what: string, fn: () => Promise<void>, round = this.lastRound): Promise<boolean> {
    try {
      await fn();
      return true;
    } catch (e) {
      const text = `Storage error (${what}): ${errText(e)}`;
      if (!this.noticed.has(text)) {
        this.noticed.add(text);
        this.journal.add(round, { kind: "notice", level: "warn", text });
      }
      return false;
    }
  }

  private notice(level: "info" | "warn" | "error", text: string, round = this.lastRound): void {
    this.journal.add(round, { kind: "notice", level, text });
  }

  private progress(round: number): void {
    const usage = { ...this.budgets.usage };
    this.emit({
      type: "progress",
      stage: this.stage ?? "interpret",
      round,
      elapsedMs: this.budgets.activeMs(),
      usage,
      weightedUsage: weightedUsage(usage),
      usagePct: this.budgets.usagePct(),
      budgets: this.settings,
    });
  }

  // ---------- finishing ----------

  private async finish(o: Outcome): Promise<PieceRecord> {
    const { engine, store, backend } = this.deps;
    this.budgets.pause(); // the piece clock stops here
    const round = this.lastRound;
    let finalImageId: string | null = null;
    if (this.record) {
      await this.frame(round, "final");
      try {
        const png = await engine.snapshot({ size: this.settings.canvasSize, format: "png" });
        const key = `piece/${this.id}/final.png`;
        if (await this.save("final image", () => store.putBlob(key, png), round)) finalImageId = key;
      } catch (e) {
        this.notice("warn", `Could not export the final image: ${errText(e)}`, round);
      }
    }
    this.journal.add(round, { kind: "finish", verdict: o.verdict, endedBy: o.endedBy });
    const base: PieceRecord = this.record ?? {
      id: this.id,
      createdAt: this.clock.now(),
      prompt: this.input.prompt,
      settings: this.settings,
      memorySnapshot: structuredClone(EMPTY_MEMORY),
      journal: [],
      frameIds: [],
      finalImageId: null,
      verdict: null,
      endedBy: "in_progress",
      usage: { ...ZERO_USAGE },
      durationMs: 0,
      rounds: 0,
    };
    const build = (): PieceRecord => ({
      ...base,
      journal: [...this.journal.entries],
      frameIds: [...this.frameIds],
      finalImageId,
      verdict: o.verdict,
      endedBy: o.endedBy,
      usage: { ...this.budgets.usage },
      durationMs: this.budgets.activeMs(),
      rounds: this.budgets.roundsUsed,
    });
    let record = build();
    this.journal.drainUnflushed(); // finalize carries the whole journal
    if (!(await this.save("piece", () => store.finalize(structuredClone(record)), round))) record = build();
    this.record = record;
    if (this.session) {
      try {
        await backend.close(this.session);
      } catch {
        // closing is best effort
      }
    }
    this.emit({ type: "ended", record });
    return record;
  }
}
