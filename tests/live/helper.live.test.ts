// OPT-IN: spends real Claude subscription usage (one tiny turn). Run via `npm run test:live`.
// Never logs account info, only pass/fail, usage numbers and error codes.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer, type ViteDevServer } from "vite";
import type { AddressInfo } from "node:net";
import { artistHelper } from "../../helper/plugin";
import { HelperBackend } from "../../src/director/helperBackend";
import { BackendError } from "../../src/director/backend";
import { ARTIST_TURN_SCHEMA } from "../../src/director/schema";

let server: ViteDevServer;
let backend: HelperBackend;

beforeAll(async () => {
  server = await createServer({
    configFile: false,
    logLevel: "silent",
    plugins: [artistHelper()],
    server: { port: 0, host: "127.0.0.1", ws: false },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  await server.listen();
  const port = (server.httpServer!.address() as AddressInfo).port;
  backend = new HelperBackend({ baseUrl: `http://127.0.0.1:${port}` });
});
afterAll(async () => {
  await server?.close();
});

describe("live helper", () => {
  it("health, real ARTIST_TURN_SCHEMA accepted, one minimal turn, close", async () => {
    const h = await backend.health();
    console.log(`health: ok=${h.ok} loggedIn=${h.loggedIn} models=${h.models.length}`);
    expect(h.ok).toBe(true);
    expect(h.loggedIn).toBe(true);
    const model = h.models.find((m) => /haiku/i.test(m)) ?? h.models[0];
    expect(model).toBeTruthy();

    const s = await backend.open({
      model: model!,
      effort: "low",
      systemPrompt: "Reply only with the requested JSON.",
      schema: ARTIST_TURN_SCHEMA,
    });
    try {
      const r = await backend.turn(s, { text: 'stage "interpret", thought "ok", ops []' }, () => {});
      const t = r.turn as { stage?: unknown; thought?: unknown; ops?: unknown };
      expect(typeof t.stage).toBe("string");
      expect(typeof t.thought).toBe("string");
      expect(Array.isArray(t.ops)).toBe(true);
      expect(r.usage.outputTokens).toBeGreaterThan(0);
      console.log(`turn: in=${r.usage.inputTokens} out=${r.usage.outputTokens}`);
    } catch (e) {
      if (e instanceof BackendError) console.log(`turn failed: code=${e.code}`);
      throw e;
    } finally {
      await backend.close(s);
    }
  });
});
