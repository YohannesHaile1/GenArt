import { describe, it, expect } from "vitest";
import { HelperBackend } from "../../src/director/helperBackend";
import { BackendError } from "../../src/director/backend";
import { ERROR_MESSAGES } from "../../src/director/errorMessages";

const USAGE = { inputTokens: 1, outputTokens: 2, cacheReadTokens: 0, cacheWriteTokens: 0 };

function sse(text: string, status = 200): Response {
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      c.enqueue(new TextEncoder().encode(text));
      c.close();
    },
  });
  return new Response(body, { status, headers: { "content-type": "text/event-stream" } });
}
const ev = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

interface Call { url: string; body: Record<string, unknown> | null; method: string }
function stub(handler: (c: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const call: Call = { url: String(input), method: init?.method ?? "GET", body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { f, calls };
}
const rejecting = (): typeof fetch => (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch;

describe("HelperBackend", () => {
  it("turn streams thoughts and resolves {turn, usage}", async () => {
    const { f, calls } = stub(() => sse(": hb\n\n" + ev("thought_delta", { text: "he" }) + ev("thought_delta", { text: "llo" }) + ev("turn", { turn: { a: 1 }, usage: USAGE })));
    const b = new HelperBackend({ fetch: f, baseUrl: "http://h" });
    const thoughts: string[] = [];
    const r = await b.turn({ id: "s1" }, { text: "hi", image: "QUJD" }, (d) => thoughts.push(d));
    expect(thoughts).toEqual(["he", "llo"]);
    expect(r).toEqual({ turn: { a: 1 }, usage: USAGE });
    expect(calls[0]).toMatchObject({ url: "http://h/api/turn", method: "POST", body: { sessionId: "s1", text: "hi", imageJpegBase64: "QUJD" } });
  });

  it("omits the image field when there is no image", async () => {
    const { f, calls } = stub(() => sse(ev("turn", { turn: {}, usage: USAGE })));
    await new HelperBackend({ fetch: f }).turn({ id: "s" }, { text: "t" }, () => {});
    expect(calls[0]!.url).toBe("/api/turn");
    expect(calls[0]!.body).toEqual({ sessionId: "s", text: "t" });
  });

  it("SSE usage_limit error carries code, message and resetsAt", async () => {
    const { f } = stub(() => sse(ev("error", { code: "usage_limit", message: "limit", resetsAt: 12345 })));
    const e = await new HelperBackend({ fetch: f }).turn({ id: "s" }, { text: "t" }, () => {}).catch((x: unknown) => x);
    expect(e).toBeInstanceOf(BackendError);
    expect(e).toMatchObject({ code: "usage_limit", message: "limit", resetsAt: 12345 });
  });

  it("stream ending without a turn is a network error", async () => {
    const { f } = stub(() => sse(ev("thought_delta", { text: "x" })));
    const e = await new HelperBackend({ fetch: f }).turn({ id: "s" }, { text: "t" }, () => {}).catch((x: unknown) => x);
    expect(e).toMatchObject({ code: "network" });
  });

  it("fetch rejection maps to helper_down on every call", async () => {
    const b = new HelperBackend({ fetch: rejecting() });
    const msg = ERROR_MESSAGES.helper_down;
    const s = { id: "s" };
    for (const p of [
      b.open({ model: "m", effort: "low", systemPrompt: "p", schema: {} }),
      b.turn(s, { text: "t" }, () => {}),
      b.interrupt(s),
      b.close(s),
    ]) {
      await expect(p).rejects.toMatchObject({ code: "helper_down", message: msg });
    }
  });

  it("/api/turn 404 maps to aborted", async () => {
    const { f } = stub(() => json(404, { code: "aborted", message: "x" }));
    await expect(new HelperBackend({ fetch: f }).turn({ id: "s" }, { text: "t" }, () => {})).rejects.toMatchObject({ code: "aborted", message: ERROR_MESSAGES.aborted });
  });

  it("open posts the session options and returns the id", async () => {
    const { f, calls } = stub(() => json(200, { sessionId: "abc" }));
    const r = await new HelperBackend({ fetch: f }).open({ model: "m", effort: "high", systemPrompt: "p", schema: { type: "object" } });
    expect(r).toEqual({ id: "abc" });
    expect(calls[0]).toMatchObject({ url: "/api/session", body: { model: "m", effort: "high", systemPrompt: "p", schema: { type: "object" } } });
  });

  it("interrupt and close POST the right paths with {sessionId}", async () => {
    const { f, calls } = stub(() => json(200, { ok: true }));
    const b = new HelperBackend({ fetch: f });
    await b.interrupt({ id: "s9" });
    await b.close({ id: "s9" });
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ["POST", "/api/interrupt", { sessionId: "s9" }],
      ["POST", "/api/stop", { sessionId: "s9" }],
    ]);
  });

  it("health returns the helper's status", async () => {
    const h = { ok: true, loggedIn: true, authMode: "subscription", models: ["m"] };
    const { f, calls } = stub(() => json(200, h));
    expect(await new HelperBackend({ fetch: f }).health()).toEqual(h);
    expect(calls[0]).toMatchObject({ url: "/api/health", method: "GET" });
  });

  it("health never throws", async () => {
    const down = await new HelperBackend({ fetch: rejecting() }).health();
    expect(down).toMatchObject({ ok: false, loggedIn: false, authMode: "unknown", models: [] });
    expect(typeof down.detail).toBe("string");
    const { f } = stub(() => json(500, {}));
    expect(await new HelperBackend({ fetch: f }).health()).toMatchObject({ ok: false, loggedIn: false });
  });
});
