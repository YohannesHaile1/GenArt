import { describe, expect, it } from "vitest";
import { BackendError, type ArtistBackend } from "../../src/director/backend";
import { FakeClock } from "../../src/director/clock";
import { FakeBackend } from "../../src/director/fakeBackend";

const openOpts = { model: "m", effort: "low" as const, systemPrompt: "s", schema: {} };

describe("FakeBackend", () => {
  it("returns scripted turn with usage defaults", async () => {
    const b: ArtistBackend = new FakeBackend([{ turn: { a: 1 } }, { turn: 2, usage: { outputTokens: 7 } }]);
    const s = await b.open(openOpts);
    const r = await b.turn(s, { text: "hi" }, () => {});
    expect(r.turn).toEqual({ a: 1 });
    expect(r.usage).toEqual({ inputTokens: 1000, outputTokens: 100, cacheReadTokens: 0, cacheWriteTokens: 0 });
    const r2 = await b.turn(s, { text: "x" }, () => {});
    expect(r2.usage.outputTokens).toBe(7);
    expect(r2.usage.inputTokens).toBe(1000);
  });

  it("streams thought chunks before resolving", async () => {
    const b = new FakeBackend([{ turn: { thought: "abcdefghi" }, thoughtChunks: 3 }]);
    const s = await b.open(openOpts);
    const chunks: string[] = [];
    await b.turn(s, { text: "" }, (d) => chunks.push(d));
    expect(chunks).toHaveLength(3);
    expect(chunks.join("")).toBe("abcdefghi");
  });

  it("error step rejects with BackendError", async () => {
    const b = new FakeBackend([{ error: "usage_limit", message: "limit", resetsAt: 123 }]);
    const s = await b.open(openOpts);
    const e = await b.turn(s, { text: "" }, () => {}).catch((x) => x);
    expect(e).toBeInstanceOf(BackendError);
    expect(e.code).toBe("usage_limit");
    expect(e.resetsAt).toBe(123);
  });

  it("honours delayMs via FakeClock", async () => {
    const clock = new FakeClock();
    const b = new FakeBackend([{ turn: 1, delayMs: 500 }], { clock });
    const s = await b.open(openOpts);
    let done = false;
    const p = b.turn(s, { text: "" }, () => {}).then(() => { done = true; });
    await Promise.resolve();
    clock.advance(499);
    await Promise.resolve();
    expect(done).toBe(false);
    clock.advance(1);
    await p;
    expect(done).toBe(true);
  });

  it("interrupt rejects pending turn; next turn works", async () => {
    const clock = new FakeClock();
    const b = new FakeBackend([{ turn: 1, delayMs: 500 }, { turn: 2 }], { clock });
    const s = await b.open(openOpts);
    const p = b.turn(s, { text: "" }, () => {});
    const caught = p.catch((x) => x);
    await b.interrupt(s);
    const e = await caught;
    expect(e).toBeInstanceOf(BackendError);
    expect(e.code).toBe("interrupted");
    const r = await b.turn(s, { text: "" }, () => {});
    expect(r.turn).toBe(2);
  });

  it("rejects when script exhausted", async () => {
    const b = new FakeBackend([]);
    const s = await b.open(openOpts);
    const e = await b.turn(s, { text: "" }, () => {}).catch((x) => x);
    expect(e).toBeInstanceOf(BackendError);
    expect(e.code).toBe("internal");
    expect(e.message).toBe("script exhausted");
  });

  it("supports function scripts", async () => {
    const b = new FakeBackend((msg, n) => ({ turn: `${msg.text}:${n}` }));
    const s = await b.open(openOpts);
    expect((await b.turn(s, { text: "a" }, () => {})).turn).toBe("a:0");
    expect((await b.turn(s, { text: "b" }, () => {})).turn).toBe("b:1");
  });

  it("records calls in order and reports health", async () => {
    const b = new FakeBackend([{ turn: 1 }], { health: { loggedIn: false } });
    const s = await b.open(openOpts);
    await b.turn(s, { text: "t" }, () => {});
    await b.interrupt(s);
    await b.close(s);
    expect(b.calls.map((c) => c.kind)).toEqual(["open", "turn", "interrupt", "close"]);
    expect(await b.health()).toEqual({ ok: true, loggedIn: false, authMode: "subscription", models: ["claude-sonnet-5-5"] });
    expect(await new FakeBackend([]).health()).toEqual({ ok: true, loggedIn: true, authMode: "subscription", models: ["claude-sonnet-5-5"] });
  });
});
