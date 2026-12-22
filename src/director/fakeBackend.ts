import type { Effort, Usage } from "../shared/types";
import {
  BackendError,
  type ArtistBackend,
  type BackendErrorCode,
  type HealthStatus,
  type SessionRef,
} from "./backend";
import { realClock, type Clock } from "./clock";

export type FakeStep =
  | { turn: unknown; usage?: Partial<Usage>; delayMs?: number; thoughtChunks?: number }
  | { error: BackendErrorCode; message?: string; resetsAt?: number; delayMs?: number };

type Script = FakeStep[] | ((msg: { text: string; image?: string }, n: number) => FakeStep);

export class FakeBackend implements ArtistBackend {
  readonly calls: { kind: "open" | "turn" | "interrupt" | "close"; payload?: unknown }[] = [];
  private readonly clock: Clock;
  private readonly healthOpts: Partial<HealthStatus>;
  private turnCount = 0;
  private sessionCount = 0;
  private pendingInterrupts = new Set<() => void>();

  constructor(
    private readonly script: Script,
    opts: { clock?: Clock; health?: Partial<HealthStatus> } = {},
  ) {
    this.clock = opts.clock ?? realClock;
    this.healthOpts = opts.health ?? {};
  }

  async health(): Promise<HealthStatus> {
    return {
      ok: true,
      loggedIn: true,
      authMode: "subscription",
      models: ["claude-sonnet-5-5"],
      ...this.healthOpts,
    };
  }

  async open(o: { model: string; effort: Effort; systemPrompt: string; schema: object }): Promise<SessionRef> {
    this.calls.push({ kind: "open", payload: o });
    return { id: `fake-${++this.sessionCount}` };
  }

  async turn(
    s: SessionRef,
    msg: { text: string; image?: string },
    onThought: (delta: string) => void,
  ): Promise<{ turn: unknown; usage: Usage }> {
    this.calls.push({ kind: "turn", payload: { session: s, msg } });
    const n = this.turnCount++;
    const step = typeof this.script === "function" ? this.script(msg, n) : this.script[n];
    if (!step) throw new BackendError("internal", "script exhausted");

    if (step.delayMs && step.delayMs > 0) {
      let cancel!: () => void;
      const interrupted = new Promise<never>((_, reject) => {
        cancel = () => reject(new BackendError("interrupted", "interrupted"));
      });
      this.pendingInterrupts.add(cancel);
      try {
        await Promise.race([this.clock.sleep(step.delayMs), interrupted]);
      } finally {
        this.pendingInterrupts.delete(cancel);
      }
    }

    if ("error" in step) {
      throw new BackendError(step.error, step.message ?? step.error, step.resetsAt);
    }

    const chunks = step.thoughtChunks ?? 0;
    const thought = (step.turn as { thought?: unknown } | null)?.thought;
    if (chunks > 0 && typeof thought === "string" && thought.length > 0) {
      const size = Math.ceil(thought.length / chunks);
      for (let i = 0; i < chunks; i++) {
        const piece = thought.slice(i * size, (i + 1) * size);
        if (piece) onThought(piece);
      }
    }

    return {
      turn: step.turn,
      usage: {
        inputTokens: 1000,
        outputTokens: 100,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        ...step.usage,
      },
    };
  }

  async interrupt(s: SessionRef): Promise<void> {
    this.calls.push({ kind: "interrupt", payload: s });
    const pending = [...this.pendingInterrupts];
    this.pendingInterrupts.clear();
    for (const cancel of pending) cancel();
  }

  async close(s: SessionRef): Promise<void> {
    this.calls.push({ kind: "close", payload: s });
  }
}
