// Test support: a scripted fake SdkFactory. Never touches the real SDK.
import type { SdkEvent, SdkFactory, SdkQuery, UserMsg } from "../../helper/sdkAdapter";
import type { Usage } from "../../src/shared/types";

export const USAGE: Usage = { inputTokens: 3, outputTokens: 80, cacheReadTokens: 2000, cacheWriteTokens: 10 };

export class FakeQuery implements SdkQuery {
  pushed: UserMsg[] = [];
  interrupts = 0;
  closed = false;
  /** Called on every push; script the reply by calling emit(). */
  onPush: (msg: UserMsg, q: FakeQuery) => void = () => {};
  /** Called on interrupt; by default ends the turn the way the SDK does (error_during_execution). */
  onInterrupt: (q: FakeQuery) => void = (q) => q.emit({ kind: "error", error: new Error("error_during_execution") });

  private buf: SdkEvent[] = [];
  private wake: (() => void) | null = null;
  private ended = false;

  constructor(public opts: Parameters<SdkFactory["open"]>[0]) {}

  emit(ev: SdkEvent): void {
    this.buf.push(ev);
    this.wake?.();
  }
  end(): void {
    this.ended = true;
    this.wake?.();
  }
  push(msg: UserMsg): void {
    this.pushed.push(msg);
    this.onPush(msg, this);
  }
  async interrupt(): Promise<void> {
    this.interrupts++;
    this.onInterrupt(this);
  }
  close(): void {
    this.closed = true;
    this.end();
  }
  get messages(): AsyncIterable<SdkEvent> {
    const self = this;
    return {
      async *[Symbol.asyncIterator]() {
        for (;;) {
          const ev = self.buf.shift();
          if (ev) {
            yield ev;
            continue;
          }
          if (self.ended) return;
          await new Promise<void>((r) => (self.wake = r));
          self.wake = null;
        }
      },
    };
  }
}

/** Replies to every push with the JSON split into small deltas, then a result. */
export function scriptedReply(q: FakeQuery, turn: object, chunk = 3): void {
  const json = JSON.stringify(turn);
  for (let i = 0; i < json.length; i += chunk) q.emit({ kind: "delta", text: json.slice(i, i + chunk) });
  q.emit({ kind: "result", structured: turn, usage: USAGE });
}

export class FakeFactory implements SdkFactory {
  queries: FakeQuery[] = [];
  healthCalls = 0;
  /** Applied to each new query before it is returned. */
  setup: (q: FakeQuery) => void = (q) => {
    q.onPush = (_m, qq) => scriptedReply(qq, { stage: "block-in", thought: "a warm sky" });
  };
  open(o: Parameters<SdkFactory["open"]>[0]): SdkQuery {
    const q = new FakeQuery(o);
    this.setup(q);
    this.queries.push(q);
    return q;
  }
  /** Overrides health() when set (e.g. to report logged out or throw). */
  healthImpl: (() => ReturnType<SdkFactory["health"]>) | null = null;
  async health() {
    this.healthCalls++;
    if (this.healthImpl) return this.healthImpl();
    return { loggedIn: true, authMode: "subscription" as const, models: ["claude-sonnet-5-5"], sdkVersion: "0.0.0-fake" };
  }
}
