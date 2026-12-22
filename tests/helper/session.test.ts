import { describe, it, expect } from "vitest";
import { DEFAULT_IDLE_MS, MAX_SESSIONS, SessionManager, USAGE_LIMIT_IDLE_MS } from "../../helper/session";
import { FakeFactory, FakeQuery, USAGE, scriptedReply } from "./fakeSdk";

const OPEN = { model: "claude-sonnet-5-5", effort: "low" as const, systemPrompt: "sys", schema: { type: "object" } };
const TURN = { stage: "block-in", thought: "a \"warm\" sky\nthen sea", ops: [{ op: "wash" }] };

function setup(opts?: ConstructorParameters<typeof SessionManager>[1]) {
  const f = new FakeFactory();
  const m = new SessionManager(f, opts);
  return { f, m };
}

describe("SessionManager", () => {
  it("open passes options to the factory and returns a uuid", () => {
    const { f, m } = setup();
    const id = m.open(OPEN);
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(f.queries[0]?.opts).toEqual(OPEN);
    expect(m.has(id)).toBe(true);
    expect(m.has("nope")).toBe(false);
  });

  it("turn streams decoded thought deltas, then resolves structured output and usage", async () => {
    const { f, m } = setup();
    f.setup = (q) => (q.onPush = (_msg, qq) => scriptedReply(qq, TURN, 2));
    const id = m.open(OPEN);
    const deltas: string[] = [];
    const r = await m.turn(id, { text: "round 1", imageJpegBase64: "AAAA" }, (d) => deltas.push(d));
    expect(deltas.length).toBeGreaterThan(1);
    expect(deltas.join("")).toBe(TURN.thought);
    expect(r).toEqual({ turn: TURN, usage: USAGE });
    expect(f.queries[0]?.pushed).toEqual([{ text: "round 1", imageJpegBase64: "AAAA" }]);
  });

  it("each turn gets a fresh thought extractor", async () => {
    const { f, m } = setup();
    let n = 0;
    f.setup = (q) => (q.onPush = (_msg, qq) => scriptedReply(qq, { thought: `t${++n}` }));
    const id = m.open(OPEN);
    const a: string[] = [];
    const b: string[] = [];
    await m.turn(id, { text: "1" }, (d) => a.push(d));
    await m.turn(id, { text: "2" }, (d) => b.push(d));
    expect(a.join("")).toBe("t1");
    expect(b.join("")).toBe("t2");
  });

  it("error event rejects with the mapped code", async () => {
    const { f, m } = setup();
    f.setup = (q) => (q.onPush = (_msg, qq) => qq.emit({ kind: "error", error: new Error("Please log in") }));
    const id = m.open(OPEN);
    await expect(m.turn(id, { text: "x" }, () => {})).rejects.toMatchObject({ code: "not_logged_in" });
  });

  it("error event code hint and structured resetsAt override text mapping", async () => {
    const { f, m } = setup();
    f.setup = (q) =>
      (q.onPush = (_msg, qq) =>
        qq.emit({ kind: "error", error: new Error("boom"), code: "usage_limit", resetsAt: 1_900_000_000_000 }));
    const id = m.open(OPEN);
    await expect(m.turn(id, { text: "x" }, () => {})).rejects.toMatchObject({
      code: "usage_limit",
      message: "Your Claude usage limit has been reached.",
      resetsAt: 1_900_000_000_000,
    });
  });

  it("resetsAt is dropped when the error is not a usage limit", async () => {
    const { f, m } = setup();
    f.setup = (q) => (q.onPush = (_msg, qq) => qq.emit({ kind: "error", error: new Error("boom"), resetsAt: 1_900_000_000_000 }));
    const id = m.open(OPEN);
    const err = await m.turn(id, { text: "x" }, () => {}).catch((e: unknown) => e);
    expect(err).toMatchObject({ code: "internal" });
    expect((err as { resetsAt?: number }).resetsAt).toBeUndefined();
  });

  it("interrupt rejects the in-flight turn with interrupted, and the next turn succeeds", async () => {
    const { f, m } = setup();
    let pushes = 0;
    f.setup = (q) =>
      (q.onPush = (_msg, qq) => {
        pushes++;
        if (pushes === 1) qq.emit({ kind: "delta", text: '{"thought":"hal' });
        else scriptedReply(qq, TURN);
      });
    const id = m.open(OPEN);
    const p1 = m.turn(id, { text: "1" }, () => {});
    await new Promise((r) => setTimeout(r, 5));
    await m.interrupt(id);
    await expect(p1).rejects.toMatchObject({ code: "interrupted", message: "The turn was interrupted." });
    expect(f.queries[0]?.interrupts).toBe(1);
    await expect(m.turn(id, { text: "2" }, () => {})).resolves.toEqual({ turn: TURN, usage: USAGE });
  });

  it("an interrupted turn the SDK never ends poisons the session: stopped, caller gets aborted, late result goes nowhere", async () => {
    const { f, m } = setup({ interruptGraceMs: 20 });
    let pushes = 0;
    f.setup = (q) => {
      q.onInterrupt = () => {}; // SDK never ends the interrupted turn in time
      q.onPush = (_msg, qq) => {
        pushes++;
        if (pushes > 1) scriptedReply(qq, { thought: "must not happen" });
      };
    };
    const id = m.open(OPEN);
    const p1 = m.turn(id, { text: "1" }, () => {});
    const t0 = Date.now();
    await m.interrupt(id);
    expect(Date.now() - t0).toBeLessThan(1000);
    await expect(p1).rejects.toMatchObject({ code: "aborted" });
    const q = f.queries[0] as FakeQuery;
    expect(q.closed).toBe(true);
    expect(m.has(id)).toBe(false);
    // the late error_during_execution must not answer or reject anything that follows
    q.emit({ kind: "error", error: new Error("error_during_execution") });
    await expect(m.turn(id, { text: "2" }, () => {})).rejects.toMatchObject({ code: "aborted" });
    expect(pushes).toBe(1);
  });

  it("interrupt returns within the grace period even if the SDK interrupt() never resolves", async () => {
    const { f, m } = setup({ interruptGraceMs: 20 });
    f.setup = (q) => {
      q.onPush = () => {};
      q.interrupt = () => new Promise<void>(() => {});
    };
    const id = m.open(OPEN);
    const p1 = m.turn(id, { text: "1" }, () => {});
    const t0 = Date.now();
    await m.interrupt(id);
    expect(Date.now() - t0).toBeLessThan(1000);
    await expect(p1).rejects.toMatchObject({ code: "aborted" });
    expect(m.has(id)).toBe(false);
    expect(f.queries[0]?.closed).toBe(true);
  });

  it("interrupt waits for the SDK to end the turn, so the next turn starts clean", async () => {
    const { f, m } = setup();
    let pushes = 0;
    f.setup = (q) => {
      q.onInterrupt = (qq) => setTimeout(() => qq.emit({ kind: "error", error: new Error("error_during_execution") }), 10);
      q.onPush = (_msg, qq) => {
        if (++pushes === 2) scriptedReply(qq, { thought: "second" });
      };
    };
    const id = m.open(OPEN);
    const p1 = m.turn(id, { text: "1" }, () => {});
    await m.interrupt(id);
    await expect(p1).rejects.toMatchObject({ code: "interrupted" });
    await expect(m.turn(id, { text: "2" }, () => {})).resolves.toEqual({ turn: { thought: "second" }, usage: USAGE });
  });

  it("interrupt with no turn in flight is a no-op", async () => {
    const { f, m } = setup();
    const id = m.open(OPEN);
    await m.interrupt(id);
    await m.interrupt("unknown");
    expect(f.queries[0]?.interrupts).toBe(0);
  });

  it("rejects a concurrent turn", async () => {
    const { f, m } = setup();
    f.setup = (q) => (q.onPush = () => {});
    const id = m.open(OPEN);
    void m.turn(id, { text: "1" }, () => {}).catch(() => {});
    await expect(m.turn(id, { text: "2" }, () => {})).rejects.toMatchObject({
      code: "internal",
      message: "turn already in progress",
    });
    expect(f.queries[0]?.pushed).toHaveLength(1);
  });

  it("turn on an unknown session rejects aborted", async () => {
    const { m } = setup();
    await expect(m.turn("nope", { text: "x" }, () => {})).rejects.toMatchObject({ code: "aborted" });
  });

  it("stop closes the query, rejects the in-flight turn and forgets the session", async () => {
    const { f, m } = setup();
    f.setup = (q) => (q.onPush = () => {});
    const id = m.open(OPEN);
    const p = m.turn(id, { text: "1" }, () => {});
    m.stop(id);
    await expect(p).rejects.toMatchObject({ code: "aborted" });
    expect(f.queries[0]?.closed).toBe(true);
    expect(m.has(id)).toBe(false);
    m.stop(id); // idempotent
  });

  it("a query stream that ends drops the session", async () => {
    const { f, m } = setup();
    f.setup = (q) => (q.onPush = (_m, qq) => qq.end());
    const id = m.open(OPEN);
    await expect(m.turn(id, { text: "1" }, () => {})).rejects.toMatchObject({ code: "aborted" });
    expect(m.has(id)).toBe(false);
  });

  it("sweepIdle closes sessions idle longer than idleMs (default 30 min)", async () => {
    expect(DEFAULT_IDLE_MS).toBe(30 * 60_000);
    let now = 1_000_000;
    const { f, m } = setup({ now: () => now });
    const a = m.open(OPEN);
    now += 20 * 60_000;
    const b = m.open(OPEN);
    now += 10 * 60_000 + 1; // a idle 30 min + 1 ms, b idle 10 min + 1 ms
    m.sweepIdle();
    expect(m.has(a)).toBe(false);
    expect(f.queries[0]?.closed).toBe(true);
    expect(m.has(b)).toBe(true);
    // a turn refreshes the idle clock
    await m.turn(b, { text: "x" }, () => {});
    now += 25 * 60_000;
    m.sweepIdle();
    expect(m.has(b)).toBe(true);
    now += 5 * 60_000 + 1;
    m.sweepIdle();
    expect(m.has(b)).toBe(false);
  });

  it("a session whose last turn hit the usage limit is kept for 6 h (design phase 3: survives a usage-limit pause)", async () => {
    expect(USAGE_LIMIT_IDLE_MS).toBe(6 * 3600_000);
    let now = 1_000_000;
    const { f, m } = setup({ now: () => now });
    let limited = true;
    f.setup = (q) =>
      (q.onPush = (_msg, qq) =>
        limited ? qq.emit({ kind: "error", error: new Error("limit"), code: "usage_limit" }) : scriptedReply(qq, TURN));
    const id = m.open(OPEN);
    await expect(m.turn(id, { text: "x" }, () => {})).rejects.toMatchObject({ code: "usage_limit" });
    now += 5 * 3600_000;
    m.sweepIdle();
    expect(m.has(id)).toBe(true);
    // after the pause a good turn returns the session to the short idle window
    limited = false;
    await m.turn(id, { text: "y" }, () => {});
    now += 30 * 60_000 + 1;
    m.sweepIdle();
    expect(m.has(id)).toBe(false);
  });

  it("caps open sessions: opening past the cap closes the least-recently-used idle session", async () => {
    expect(MAX_SESSIONS).toBe(4);
    let now = 0;
    const { f, m } = setup({ now: () => now });
    f.setup = (q) => (q.onPush = (_msg, qq) => scriptedReply(qq, TURN));
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      now += 1000;
      ids.push(m.open(OPEN));
    }
    now += 1000;
    await m.turn(ids[0] as string, { text: "x" }, () => {}); // ids[0] is now the most recently used
    now += 1000;
    const e = m.open(OPEN);
    expect(m.has(e)).toBe(true);
    expect(m.has(ids[1] as string)).toBe(false); // the LRU idle one
    expect(f.queries[1]?.closed).toBe(true);
    expect([ids[0], ids[2], ids[3]].every((id) => m.has(id as string))).toBe(true);
    expect(m.size).toBe(4);
  });

  it("the cap never closes a session with a turn in flight", () => {
    let now = 0;
    const { f, m } = setup({ now: () => now });
    f.setup = (q) => (q.onPush = () => {}); // turns never end
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) {
      now += 1000;
      ids.push(m.open(OPEN));
    }
    void m.turn(ids[0] as string, { text: "x" }, () => {}).catch(() => {});
    void m.turn(ids[1] as string, { text: "x" }, () => {}).catch(() => {});
    now += 1000;
    m.open(OPEN);
    expect(m.has(ids[0] as string)).toBe(true);
    expect(m.has(ids[1] as string)).toBe(true);
    expect(m.has(ids[2] as string)).toBe(false); // oldest idle
    // all busy: the cap is exceeded rather than killing a live turn
    void m.turn(ids[3] as string, { text: "x" }, () => {}).catch(() => {});
    const all = [...ids.slice(0, 2), ids[3] as string];
    const last = m.open(OPEN);
    void m.turn(last, { text: "x" }, () => {}).catch(() => {});
    const extra = m.open(OPEN);
    expect(all.every((id) => m.has(id))).toBe(true);
    expect(m.has(last)).toBe(true);
    expect(m.has(extra)).toBe(true);
    expect(m.size).toBe(5);
  });

  it("sweepIdle never closes a session with a turn in flight", () => {
    let now = 0;
    const { f, m } = setup({ idleMs: 100, now: () => now });
    f.setup = (q) => (q.onPush = () => {});
    const id = m.open(OPEN);
    void m.turn(id, { text: "x" }, () => {}).catch(() => {});
    now += 1000;
    m.sweepIdle();
    expect(m.has(id)).toBe(true);
  });

  it("closeAll stops every session", () => {
    const { f, m } = setup();
    m.open(OPEN);
    m.open(OPEN);
    m.closeAll();
    expect(f.queries.every((q) => q.closed)).toBe(true);
  });
});
