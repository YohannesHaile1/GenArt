import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createServer, type ViteDevServer } from "vite";
import type { AddressInfo } from "node:net";
import { artistHelper, HEALTH_NEGATIVE_TTL_MS } from "../../helper/plugin";
import type { Plugin } from "vite";
import { readSse } from "../../src/director/sseClient";
import { FakeFactory, scriptedReply, USAGE } from "./fakeSdk";

let server: ViteDevServer;
let f: FakeFactory;
let base: string;

beforeEach(async () => {
  f = new FakeFactory();
  server = await createServer({
    configFile: false,
    logLevel: "silent",
    plugins: [artistHelper({ factory: f })],
    server: { port: 0, host: "127.0.0.1", ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await server.listen();
  const port = (server.httpServer!.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}`;
});
afterEach(async () => {
  await server.close();
});

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const OPEN = { model: "claude-sonnet-5-5", effort: "low", systemPrompt: "sys", schema: { type: "object" } };

async function openSession(): Promise<string> {
  const r = await post("/api/session", OPEN);
  expect(r.status).toBe(200);
  const j = (await r.json()) as { sessionId: string };
  return j.sessionId;
}

async function collect(r: Response) {
  const out: { event: string; data: unknown }[] = [];
  for await (const ev of readSse(r.body!)) out.push(ev);
  return out;
}

describe("artistHelper plugin", () => {
  it("GET /api/health returns the fake status and caches it", async () => {
    const r = await fetch(base + "/api/health", { headers: { origin: base } });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({
      ok: true,
      loggedIn: true,
      authMode: "subscription",
      models: ["claude-sonnet-5-5"],
      sdkVersion: "0.0.0-fake",
    });
    await fetch(base + "/api/health", { headers: { origin: base } });
    expect(f.healthCalls).toBe(1);
    expect(f.queries).toHaveLength(0); // health never opens a session or sends a prompt
  });

  it("accepts a request with no Origin but a matching Host", async () => {
    const r = await fetch(base + "/api/health");
    expect(r.status).toBe(200);
  });

  it("session -> turn streams thought_delta events then turn", async () => {
    const turn = { stage: "block-in", thought: "dusk over water", ops: [] };
    f.setup = (q) => (q.onPush = (_m, qq) => scriptedReply(qq, turn, 2));
    const id = await openSession();
    expect(f.queries[0]?.opts).toEqual(OPEN);
    const r = await post("/api/turn", { sessionId: id, text: "go", imageJpegBase64: "QUJD" });
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("text/event-stream");
    const evs = await collect(r);
    const deltas = evs.filter((e) => e.event === "thought_delta");
    expect(deltas.length).toBeGreaterThan(1);
    expect(deltas.map((e) => (e.data as { text: string }).text).join("")).toBe("dusk over water");
    expect(evs.at(-1)).toEqual({ event: "turn", data: { turn, usage: USAGE } });
    expect(evs.findIndex((e) => e.event === "turn")).toBeGreaterThan(evs.findIndex((e) => e.event === "thought_delta"));
    expect(f.queries[0]?.pushed).toEqual([{ text: "go", imageJpegBase64: "QUJD" }]);
  });

  it("turn errors arrive as an SSE error event with code, message and resetsAt", async () => {
    f.setup = (q) =>
      (q.onPush = (_m, qq) => qq.emit({ kind: "error", error: new Error("x"), code: "usage_limit", resetsAt: 1_900_000_000_000 }));
    const id = await openSession();
    const evs = await collect(await post("/api/turn", { sessionId: id, text: "go" }));
    expect(evs.at(-1)).toEqual({
      event: "error",
      data: { code: "usage_limit", message: "Your Claude usage limit has been reached.", resetsAt: 1_900_000_000_000 },
    });
  });

  it("rejects a foreign Origin with 403", async () => {
    const r = await post("/api/session", OPEN, { origin: "http://evil.example" });
    expect(r.status).toBe(403);
    const h = await fetch(base + "/api/health", { headers: { origin: "http://localhost:1" } });
    expect(h.status).toBe(403);
    expect(f.queries).toHaveLength(0);
  });

  it("rejects bodies over 2 MB with 413", async () => {
    const big = JSON.stringify({ ...OPEN, systemPrompt: "x".repeat(2 * 1024 * 1024 + 10) });
    const r = await post("/api/session", big);
    expect(r.status).toBe(413);
    expect(f.queries).toHaveLength(0);
  });

  it("rejects bad JSON and bad fields with 400", async () => {
    expect((await post("/api/session", "{nope")).status).toBe(400);
    expect((await post("/api/session", { ...OPEN, effort: "huge" })).status).toBe(400);
    expect((await post("/api/session", { ...OPEN, schema: "s" })).status).toBe(400);
    const id = await openSession();
    expect((await post("/api/turn", { sessionId: id })).status).toBe(400);
  });

  it("unknown session -> 404 on turn and interrupt", async () => {
    const r = await post("/api/turn", { sessionId: "nope", text: "x" });
    expect(r.status).toBe(404);
    expect(await r.json()).toMatchObject({ code: "aborted" });
    expect((await post("/api/interrupt", { sessionId: "nope" })).status).toBe(404);
  });

  it("unknown /api path -> 404, wrong method -> 405", async () => {
    expect((await fetch(base + "/api/nothing", { headers: { origin: base } })).status).toBe(404);
    expect((await fetch(base + "/api/session", { headers: { origin: base } })).status).toBe(405);
  });

  it("aborting the fetch mid-stream interrupts the turn", async () => {
    f.setup = (q) => (q.onPush = (_m, qq) => qq.emit({ kind: "delta", text: '{"thought":"slow' }));
    const id = await openSession();
    const ac = new AbortController();
    const resp = await fetch(base + "/api/turn", {
      method: "POST",
      headers: { "content-type": "application/json", origin: base },
      body: JSON.stringify({ sessionId: id, text: "go" }),
      signal: ac.signal,
    });
    const reader = resp.body!.getReader();
    await reader.read(); // stream is open and the turn is in flight
    expect(f.queries[0]!.interrupts).toBe(0); // reading the request body did not interrupt
    ac.abort();
    for (let i = 0; i < 100 && f.queries[0]!.interrupts === 0; i++) await new Promise((res) => setTimeout(res, 10));
    expect(f.queries[0]!.interrupts).toBe(1);
    // the session is usable again afterwards
    f.queries[0]!.onPush = (_m, qq) => scriptedReply(qq, { thought: "ok" });
    const evs = await collect(await post("/api/turn", { sessionId: id, text: "again" }));
    expect(evs.at(-1)?.event).toBe("turn");
  });

  it("/api/interrupt -> 200 {ok}", async () => {
    const id = await openSession();
    const r = await post("/api/interrupt", { sessionId: id });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
  });

  it("/api/stop -> 200 and a later turn -> 404", async () => {
    const id = await openSession();
    const r = await post("/api/stop", { sessionId: id });
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual({ ok: true });
    expect(f.queries[0]?.closed).toBe(true);
    expect((await post("/api/turn", { sessionId: id, text: "x" })).status).toBe(404);
  });

  it("closing the server closes open sessions", async () => {
    await openSession();
    await server.close();
    expect(f.queries[0]?.closed).toBe(true);
  });
});

/** Test-only plugin, registered before the helper: makes the request look as if it came from another address. */
function fakeRemote(): Plugin {
  return {
    name: "fake-remote",
    configureServer(s) {
      s.middlewares.use((req, _res, next) => {
        const fake = req.headers["x-test-remote"];
        if (typeof fake === "string") {
          const real = req.socket;
          const proxy = new Proxy(real, {
            get(t, k) {
              if (k === "remoteAddress") return fake;
              const v: unknown = Reflect.get(t, k, t);
              return typeof v === "function" ? (v as (...a: unknown[]) => unknown).bind(t) : v;
            },
          });
          Object.defineProperty(req, "socket", { value: proxy, configurable: true });
        }
        next();
      });
    },
  };
}

describe("artistHelper plugin — health caching and remote address", () => {
  let s2: ViteDevServer;
  let f2: FakeFactory;
  let base2: string;
  let now = 1_000_000;
  async function start(opts: Parameters<typeof artistHelper>[0] = {}) {
    f2 = new FakeFactory();
    s2 = await createServer({
      configFile: false,
      logLevel: "silent",
      plugins: [fakeRemote(), artistHelper({ factory: f2, now: () => now, ...opts })],
      server: { port: 0, host: "127.0.0.1", ws: false },
      optimizeDeps: { noDiscovery: true, include: [] },
    });
    await s2.listen();
    base2 = `http://127.0.0.1:${(s2.httpServer!.address() as AddressInfo).port}`;
  }
  afterEach(async () => {
    await s2?.close();
  });
  const health = (headers: Record<string, string> = {}) => fetch(base2 + "/api/health", { headers: { origin: base2, ...headers } });

  it("caches a logged-out health result for a short TTL, then checks again", async () => {
    expect(HEALTH_NEGATIVE_TTL_MS).toBe(15_000);
    await start();
    f2.healthImpl = async () => ({ loggedIn: false, authMode: "unknown", models: ["m"], sdkVersion: "0.0.0-fake" });
    expect(await (await health()).json()).toMatchObject({ loggedIn: false });
    await health();
    now += HEALTH_NEGATIVE_TTL_MS - 1;
    await health();
    expect(f2.healthCalls).toBe(1);
    now += 2;
    f2.healthImpl = null; // logged in meanwhile
    expect(await (await health()).json()).toMatchObject({ loggedIn: true });
    expect(f2.healthCalls).toBe(2);
  });

  it("caches a failed health check for the short TTL too", async () => {
    await start();
    f2.healthImpl = async () => {
      throw new Error("spawn failed");
    };
    expect(await (await health()).json()).toMatchObject({ loggedIn: false, detail: "health check failed" });
    now += 10_000;
    await health();
    expect(f2.healthCalls).toBe(1);
    now += 5_001;
    await health();
    expect(f2.healthCalls).toBe(2);
  });

  it("a logged-in result is still cached for 60 s", async () => {
    await start();
    await health();
    now += 59_000;
    await health();
    expect(f2.healthCalls).toBe(1);
    now += 1_001;
    await health();
    expect(f2.healthCalls).toBe(2);
  });

  it("rejects /api/* from a non-loopback remote address with 403, even with a loopback Host", async () => {
    await start();
    const r = await fetch(base2 + "/api/health", { headers: { "x-test-remote": "192.168.1.20" } });
    expect(r.status).toBe(403);
    const p = await fetch(base2 + "/api/session", {
      method: "POST",
      headers: { "content-type": "application/json", origin: base2, "x-test-remote": "::ffff:10.0.0.5" },
      body: JSON.stringify(OPEN),
    });
    expect(p.status).toBe(403);
    expect(f2.queries).toHaveLength(0);
    expect(f2.healthCalls).toBe(0);
    for (const ok of ["127.0.0.1", "::1", "::ffff:127.0.0.1"]) expect((await health({ "x-test-remote": ok })).status).toBe(200);
  });

  it("allowNonLoopback: true lets a remote address through (the origin check still applies)", async () => {
    await start({ allowNonLoopback: true });
    expect((await health({ "x-test-remote": "192.168.1.20" })).status).toBe(200);
    expect((await health({ "x-test-remote": "192.168.1.20", origin: "http://evil.example" })).status).toBe(403);
  });
});
