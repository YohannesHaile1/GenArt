import "../engine/ops"; // registers the op catalog so listOps() can feed validation and the system prompt
import { listOps } from "../engine/registry";
import { describe } from "../engine/analysis";
import type {
  ArtistTurn, Color, EndReason, FrameReason, GenerationSettings, MemorySnapshot, OpCall, OpResult,
  PieceRecord, Stage, TechniqueDef, Usage, Verdict,
} from "../shared/types";
import { BackendError, type ArtistBackend, type SessionRef } from "./backend";
import { addUsage, Budgets, weightedUsage, ZERO_USAGE } from "./budgets";
import { realClock, type Clock } from "./clock";
import type { EngineClient } from "./engineClient";
import { newId } from "./ids";
import { Journal } from "./journal";
import { buildCatchUpMessage, buildRoundMessage, buildSystemPrompt, MAX_TECHNIQUES } from "./prompts";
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
  /**
   * Aborted when the user stops during the reflection or it runs past REFLECT_TIMEOUT_MS. The reflect
   * function should then interrupt its turn and return promptly (the abort reason's message as error).
   */
  signal?: AbortSignal;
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
  | { type: "debug"; round: number; aiMs: number; engineMs: number; usage: Usage }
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
const LARGE_CONTEXT_TOKENS = 60_000;
const CATCH_UP_THOUGHTS = 3;
const REFLECT_ON: ReadonlySet<EndReason> = new Set<EndReason>(["artist", "time", "rounds"]);
/** The reflection turn gets this long (injected clock) before it is interrupted and counted as failed. */
export const REFLECT_TIMEOUT_MS = 60_000;
/** After an abort, how long a reflect function that ignores its signal may keep the piece open. */
const REFLECT_ABORT_GRACE_MS = 5_000;
export const REFLECTING_NOTICE = "Reflecting on the piece and updating memory…";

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
type Msg = { text: string; image?: string };
type Decision = "retry" | "end" | "stop";

/** Thrown inside the loop to end the piece at once (stop, hard time stop, end() during a pause). */
class EndSignal extends Error {
  constructor(readonly endedBy: EndReason) {
    super(`piece ended: ${endedBy}`);
  }
}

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
  /** A session was open once; reopening it means the artist must be caught up. */
  private sessionWasOpen = false;
  private openArgs: Parameters<ArtistBackend["open"]>[0] | null = null;
  private systemPrompt = "";
  private okTurns = 0;
  /** The artist lost its conversation after painting: every turn sends the catch-up until one succeeds. */
  private catchUpOwed = false;
  private largeContextNoticed = false;
  /** Per-round debug counters, reset at the start of each round and emitted as one "debug" event. */
  private dbgAiMs = 0;
  private dbgEngineMs = 0;
  private dbgUsage: Usage = ZERO_USAGE;

  /** Set while a backend turn is in flight: aborts it (interrupt + end the wait). */
  private inflight: ((sig: EndSignal) => void) | null = null;
  /** Set while paused: resolves the pause. */
  private decide: ((d: Decision) => void) | null = null;
  private finished = false;
  /** Set while the reflection runs: aborts it (user stop). */
  private reflectStop: (() => void) | null = null;
  private engineDisposed = false;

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
      stop: () => this.requestStop(),
      retry: () => this.decide?.("retry"),
      end: () => this.decide?.("end"),
      done,
    };
  }

  emit(ev: DirectorEvent): void {
    this.events.dispatchEvent(new CustomEvent(ev.type, { detail: ev }));
  }

  /**
   * Idempotent. Aborts an in-flight turn, a pause or the reflection; otherwise honoured at the next check.
   * While the piece is finishing (final frame and image), a stop makes the reflection start already aborted.
   */
  private requestStop(): void {
    if (this.reflectStop) {
      this.reflectStop();
      return;
    }
    if (this.stopRequested) return;
    this.stopRequested = true;
    if (this.finished) return;
    if (this.inflight) this.inflight(new EndSignal("user_stop"));
    else this.decide?.("stop");
  }

  private async run(): Promise<PieceRecord> {
    let outcome: Outcome;
    try {
      outcome = await this.paint();
    } catch (e) {
      if (e instanceof EndSignal) {
        outcome = { endedBy: e.endedBy, verdict: null };
      } else {
        this.journal.add(this.lastRound, { kind: "notice", level: "error", text: errText(e) });
        outcome = { endedBy: "error", verdict: null };
      }
    }
    this.finished = true;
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
    const { engine, store } = this.deps;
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

    await this.eng(0, () => engine.init({ size: s.canvasSize, seed: s.seed }));
    const ops = listOps();
    const opNames: ReadonlySet<string> = new Set(ops.map((o) => o.name));
    this.systemPrompt = buildSystemPrompt({ prompt: this.input.prompt, memory, ops, seed: s.seed });
    this.pieceTechniques = structuredClone(memory.techniques);
    this.openArgs = { model: s.model, effort: s.effort, systemPrompt: this.systemPrompt, schema: ARTIST_TURN_SCHEMA };

    this.budgets.start(); // active time runs from the first backend call (the session opens inside ask)

    let lastCalls: OpCall[] = [];
    let lastResults: OpResult[] = [];
    let skippedNext: string[] = [];
    let changedLast = false;
    let lookRequested = false;

    for (let round = 1; ; round++) {
      if (this.stopRequested) return { endedBy: "user_stop", verdict: null };
      const hard = this.budgets.hardStop();
      if (hard) return { endedBy: hard, verdict: null };
      this.dbgAiMs = 0;
      this.dbgEngineMs = 0;
      this.dbgUsage = ZERO_USAGE;
      const isFinal = this.budgets.isFinal();
      const look = round > 1 && (round % LOOK_EVERY === 1 || changedLast || lookRequested || isFinal);

      let summaryText: string | null = null;
      if (round > 1) {
        const { summary, hasBaseline } = await this.eng(round, () => engine.summary(look ? { markLook: true } : undefined));
        summaryText = describe(summary, hasBaseline);
      }
      let image: string | undefined;
      if (look) {
        image = await blobToBase64(await this.eng(round, () => engine.snapshot(LOOK_SNAPSHOT)));
        this.journal.add(round, { kind: "look" });
      }
      const roundText = (withLook: boolean): string => buildRoundMessage({
        round,
        stage: this.stage,
        timeLeftSec: Math.max(0, Math.round(this.budgets.timeLeftMs() / 1000)),
        roundsLeft: Math.max(0, s.roundBudget - this.budgets.roundsUsed),
        usagePct: this.budgets.usagePct(),
        lastCalls,
        lastResults,
        skipped: skippedNext,
        summaryText,
        look: withLook,
        isFinal,
      });
      const text = roundText(look);
      // After a lost session: the round message again, as a LOOK, with a fresh image if this round had none.
      const reopenMsg = async (): Promise<Msg> => {
        let img = image;
        if (img === undefined) {
          img = await blobToBase64(await engine.snapshot(LOOK_SNAPSHOT));
          this.journal.add(round, { kind: "look" });
        }
        return { text: roundText(round > 1), image: img };
      };

      const ctx: ValidationCtx = { opNames, techniques: this.pieceTechniques };
      const first = validateTurn(await this.ask(round, image === undefined ? { text } : { text, image }, reopenMsg), ctx);
      const v = "error" in first ? validateTurn(await this.ask(round, { text: repairMessage(first.error) }, reopenMsg), ctx) : first;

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
      this.emit({ type: "debug", round, aiMs: this.dbgAiMs, engineMs: this.dbgEngineMs, usage: { ...this.dbgUsage } });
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

  // ---------- backend calls, pausing and recovery (design phase 4 §7) ----------

  /** No turn may start after a stop or once active time is used up. */
  private checkLive(): void {
    if (this.stopRequested) throw new EndSignal("user_stop");
    if (this.budgets.timeLeftMs() <= 0) throw new EndSignal("time");
  }

  /**
   * Every backend call goes through here. A BackendError pauses the piece until retry()/end()/stop().
   * Retry resends the same message on the same session, unless the session is gone (aborted/helper_down,
   * or the resend fails with aborted): then a new session is opened and the artist is caught up.
   */
  private async ask(round: number, msg: Msg, reopenMsg: () => Promise<Msg>): Promise<unknown> {
    let afterRetry = false;
    for (;;) {
      this.checkLive();
      let reopening = false;
      try {
        let send = msg;
        if (!this.session) {
          if (!this.openArgs) throw new Error("no painting session");
          reopening = this.sessionWasOpen;
          this.session = await this.deps.backend.open(this.openArgs);
          this.sessionWasOpen = true;
          this.checkLive();
        }
        if (this.catchUpOwed) {
          send = await this.catchUp(reopenMsg);
          this.checkLive(); // a stop while the catch-up image was taken must not cost a whole AI turn
        }
        const turn = await this.turnOnce(round, this.session, send);
        this.okTurns++;
        this.catchUpOwed = false;
        return turn;
      } catch (e) {
        if (e instanceof EndSignal) throw e;
        if (this.stopRequested) throw new EndSignal("user_stop");
        const be = e instanceof BackendError ? e : new BackendError("internal", errText(e));
        if (be.code === "interrupted") throw be; // not ours: nothing sensible to retry
        if (be.code === "aborted" || be.code === "helper_down") {
          if (this.session && this.okTurns > 0) this.catchUpOwed = true;
          // Free the dropped session's helper process; best effort (the helper may be down).
          const dropped = this.session;
          if (dropped) void Promise.resolve().then(() => this.deps.backend.close(dropped)).catch(() => {});
          this.session = null;
        }
        if (afterRetry && be.code === "aborted" && !reopening) continue; // the resend found the session gone: reopen now
        await this.pauseFor(round, be.code, be.message, be.resetsAt);
        afterRetry = true;
      }
    }
  }

  /** One backend turn, raced against Stop and the hard time stop; either interrupts it and discards its reply. */
  private async turnOnce(round: number, session: SessionRef, msg: Msg): Promise<unknown> {
    const { backend } = this.deps;
    let live = true;
    let abort!: (sig: EndSignal) => void;
    const aborted = new Promise<never>((_, reject) => { abort = reject; });
    const fire = (sig: EndSignal): void => {
      if (!live) return;
      live = false;
      this.inflight = null;
      try {
        backend.interrupt(session).catch(() => {});
      } catch {
        // interrupt is best effort; the wait ends regardless
      }
      abort(sig);
    };
    this.inflight = fire;
    // Registered before the turn starts, so at an exact tie the deadline wins.
    void this.clock.sleep(Math.max(0, this.budgets.timeLeftMs())).then(() => fire(new EndSignal("time")));
    const turnStart = this.clock.now();
    const p = backend.turn(session, msg, (delta) => { if (live) this.onThought(round, delta); });
    p.catch(() => {}); // after an abort its rejection is not ours to handle
    try {
      const r = await Promise.race([p, aborted]);
      live = false;
      this.budgets.add(r.usage);
      this.dbgAiMs += Math.max(0, this.clock.now() - turnStart);
      this.dbgUsage = addUsage(this.dbgUsage, r.usage);
      if (r.usage.inputTokens > LARGE_CONTEXT_TOKENS && !this.largeContextNoticed) {
        this.largeContextNoticed = true;
        this.notice("warn", `Large context: this turn sent ${r.usage.inputTokens} input tokens; replies may get slower.`, round);
      }
      return r.turn;
    } finally {
      live = false;
      if (this.inflight === fire) this.inflight = null;
    }
  }

  private async catchUp(reopenMsg: () => Promise<Msg>): Promise<Msg> {
    const stages: Stage[] = [];
    const thoughts: string[] = [];
    const defined = new Set<string>();
    for (const e of this.journal.entries) {
      if (e.kind === "stage" && stages.at(-1) !== e.to) stages.push(e.to);
      else if (e.kind === "thought") thoughts.push(e.text);
      else if (e.kind === "technique" && e.action === "defined") defined.add(e.name);
    }
    const catchUp = buildCatchUpMessage({
      stages,
      palette: [...this.palette],
      lastThoughts: thoughts.slice(-CATCH_UP_THOUGHTS),
      techniques: this.pieceTechniques.filter((t) => defined.has(t.name)),
    });
    const m = await reopenMsg();
    return m.image === undefined ? { text: `${catchUp}\n\n${m.text}` } : { text: `${catchUp}\n\n${m.text}`, image: m.image };
  }

  /** Engine rejections (worker crash) pause with code internal; retry re-runs the same engine call. */
  /** Engine time for the debug event, measured with the injected clock (pauses excluded). */
  private async timedEngine<T>(fn: () => Promise<T>): Promise<T> {
    const t0 = this.clock.now();
    try {
      return await fn();
    } finally {
      this.dbgEngineMs += Math.max(0, this.clock.now() - t0);
    }
  }

  private async eng<T>(round: number, fn: () => Promise<T>): Promise<T> {
    for (;;) {
      try {
        return await this.timedEngine(fn);
      } catch (e) {
        if (e instanceof EndSignal) throw e;
        if (this.stopRequested) throw new EndSignal("user_stop");
        await this.pauseFor(round, "internal", errText(e));
      }
    }
  }

  /** Pause the piece clock, report, and wait. Resolves on retry; throws an EndSignal on end()/stop(). */
  private async pauseFor(round: number, code: string, message: string, resetsAt?: number): Promise<void> {
    this.budgets.pause();
    // The decision handler is in place before anyone hears of the pause: a retry/end/stop sent from a
    // `paused` listener, or during the journal flush below, is kept (the first decision wins).
    const decision = this.stopRequested
      ? Promise.resolve<Decision>("stop")
      : new Promise<Decision>((resolve) => {
          this.decide = (d) => { this.decide = null; resolve(d); };
        });
    this.notice("error", message, round);
    this.emit(resetsAt === undefined ? { type: "paused", code, message } : { type: "paused", code, message, resetsAt });
    const pending = this.journal.drainUnflushed();
    if (pending.length) await this.save("journal", () => this.deps.store.appendJournal(this.id, pending), round);
    const d = await decision;
    this.decide = null;
    if (d === "stop") throw new EndSignal("user_stop");
    if (d === "end") throw new EndSignal("error");
    this.budgets.resume();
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
      const bg = this.palette[0] ?? (await this.eng(round, () => engine.summary())).summary.dominant[0]?.color ?? FALLBACK_BG;
      await this.eng(round, () => engine.fresh({ color: bg }));
      await this.frame(round, "fresh_start");
    }

    let results: OpResult[] = [];
    if (turn.ops.length) {
      results = (await this.eng(round, () => engine.runOps({ round, calls: turn.ops, palette: [...this.palette], techniques: runLib }))).results;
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
      blob = await this.timedEngine(() => this.deps.engine.snapshot(FRAME_SNAPSHOT));
    } catch (e) {
      this.notice("warn", `Could not take a frame: ${errText(e)}`, round);
      return;
    }
    const frameId = `piece/${this.id}/frame/${this.frameSeq++}.jpg`;
    if (await this.save("frame", () => this.deps.store.putBlob(frameId, blob), round)) {
      this.frameIds.push(frameId);
      this.journal.add(round, { kind: "frame", frameId, reason });
      // Only stored frames are announced: the UI must never show a frame the gallery cannot load.
      this.emit({ type: "frame", frameId, blob, round, reason });
    }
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

  /** Saves and reflects, then disposes the engine (also on any failure), then emits `ended` once. */
  private async finish(o: Outcome): Promise<PieceRecord> {
    let record: PieceRecord;
    try {
      record = await this.finishPiece(o);
    } finally {
      this.disposeEngine();
    }
    this.emit({ type: "ended", record });
    return record;
  }

  /** Each piece owns its engine (one Worker and its buffers): release it once nothing needs it. Idempotent. */
  private disposeEngine(): void {
    if (this.engineDisposed) return;
    this.engineDisposed = true;
    try {
      this.deps.engine.dispose();
    } catch {
      // disposing is best effort
    }
  }

  private async finishPiece(o: Outcome): Promise<PieceRecord> {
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
    return this.reflectOn(record, o.endedBy, round);
  }

  /** Design phase 4 §6: after the piece clock stopped and the session closed. */
  private async reflectOn(record: PieceRecord, endedBy: EndReason, round: number): Promise<PieceRecord> {
    const { reflect, backend, memory, store } = this.deps;
    if (!reflect || this.input.rerunOf !== undefined || !REFLECT_ON.has(endedBy) || !this.systemPrompt) return record;
    // The studio renders journal notices: this one says why the piece is still open.
    this.notice("info", REFLECTING_NOTICE, round);
    const ac = new AbortController();
    let stoppedByUser = false;
    let abortedFor: string | null = null;
    const abort = (message: string): void => {
      if (abortedFor !== null) return;
      abortedFor = message;
      this.reflectStop = null;
      ac.abort(new Error(message));
    };
    let settled = false;
    this.reflectStop = () => { stoppedByUser = true; abort("reflection stopped"); };
    if (this.stopRequested) this.reflectStop(); // stopped while the piece was finishing
    else {
      void this.clock.sleep(REFLECT_TIMEOUT_MS).then(() => {
        if (!settled) abort(`reflection timed out after ${REFLECT_TIMEOUT_MS / 1000} s`);
      });
    }
    // A reflect function that ignores its signal gets a short grace after the abort, then is left behind.
    const cutOff = new Promise<{ usage: Usage | null; error: string }>((resolve) => {
      const after = (): void => {
        void this.clock.sleep(REFLECT_ABORT_GRACE_MS).then(() => resolve({ usage: null, error: abortedFor ?? "reflection stopped" }));
      };
      if (ac.signal.aborted) after();
      else ac.signal.addEventListener("abort", after, { once: true });
    });
    let res: { usage: Usage | null; error?: string };
    try {
      const p = reflect({
        backend,
        systemPrompt: this.systemPrompt,
        record: structuredClone(record),
        pieceTechniques: structuredClone(this.pieceTechniques),
        memory,
        signal: ac.signal,
      });
      p.catch(() => {}); // if it is left behind, its rejection is not ours to handle
      res = await Promise.race([p, cutOff]);
    } catch (e) {
      res = { usage: null, error: errText(e) };
    } finally {
      settled = true;
      this.reflectStop = null;
    }
    if (stoppedByUser) this.notice("info", "Reflection stopped: the memory notes were not updated.", round);
    else if (res.error !== undefined) this.notice("warn", `Memory update failed: ${res.error}`, round);
    const next: PieceRecord = {
      ...record,
      journal: [...this.journal.entries],
      usage: res.usage ? addUsage(record.usage, res.usage) : record.usage,
    };
    this.journal.drainUnflushed();
    await this.save("piece", () => store.finalize(structuredClone(next)), round);
    this.record = next;
    return next;
  }
}
