import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { mapSdkError } from "../../helper/errors";
import { createRealSdkFactory, SDK_VERSION, toEpochMs, type QueryFn, type SdkEvent } from "../../helper/sdkAdapter";

/** A fake of the SDK's query(): records options, reads the prompt stream, replays scripted SDK messages. */
function fakeSdk(script: (prompt: unknown, emit: (m: unknown) => void, fail: (e: unknown) => void) => void = () => {}) {
  const calls: { options: Record<string, unknown>; prompts: unknown[]; interrupts: number; closed: boolean }[] = [];
  const queryFn = ((p: { prompt: AsyncIterable<unknown>; options: Record<string, unknown> }) => {
    const rec = { options: p.options, prompts: [] as unknown[], interrupts: 0, closed: false };
    calls.push(rec);
    const out: unknown[] = [];
    let err: unknown;
    let wake: (() => void) | null = null;
    let ended = false;
    const emit = (m: unknown) => {
      out.push(m);
      wake?.();
    };
    const fail = (e: unknown) => {
      err = e;
      wake?.();
    };
    void (async () => {
      for await (const m of p.prompt) {
        rec.prompts.push(m);
        script(m, emit, fail);
      }
    })();
    const gen = (async function* () {
      for (;;) {
        const m = out.shift();
        if (m !== undefined) {
          yield m;
          continue;
        }
        if (err !== undefined) throw err;
        if (ended) return;
        await new Promise<void>((r) => (wake = r));
        wake = null;
      }
    })();
    return Object.assign(gen, {
      interrupt: async () => {
        rec.interrupts++;
        return { still_queued: [] };
      },
      close: () => {
        rec.closed = true;
        ended = true;
        wake?.();
      },
      accountInfo: async () => ({ email: "owner@example.com", organization: "Org", subscriptionType: "Claude Pro", apiProvider: "firstParty" }),
      supportedModels: async () => [{ value: "default" }, { value: "claude-sonnet-5" }],
    });
  }) as unknown as QueryFn;
  return { calls, queryFn };
}

const OPEN = { model: "claude-sonnet-5-5", effort: "low" as const, systemPrompt: "sys", schema: { type: "object" } };
const ENV = { PATH: "/bin", HOME: "/h", ANTHROPIC_API_KEY: "sk-ant-secret", ANTHROPIC_AUTH_TOKEN: "t", ANTHROPIC_BASE_URL: "u" };

async function take(it: AsyncIterator<SdkEvent>, n: number): Promise<SdkEvent[]> {
  const out: SdkEvent[] = [];
  for (let i = 0; i < n; i++) {
    const r = await it.next();
    if (r.done) break;
    out.push(r.value);
  }
  return out;
}

const SUCCESS = {
  type: "result",
  subtype: "success",
  is_error: false,
  structured_output: { thought: "hi" },
  result: '{"thought":"hi"}',
  usage: { input_tokens: 3, output_tokens: 90, cache_read_input_tokens: 2099, cache_creation_input_tokens: 12 },
  total_cost_usd: 0.03,
};
const delta = (partial_json: string) => ({
  type: "stream_event",
  parent_tool_use_id: null,
  event: { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json } },
});

describe("createRealSdkFactory", () => {
  it("passes the binding SDK options and strips every ANTHROPIC_* var from a copy of the env", () => {
    const { calls, queryFn } = fakeSdk();
    createRealSdkFactory({ queryFn, env: ENV }).open(OPEN);
    const o = calls[0]!.options;
    expect(o).toMatchObject({
      model: "claude-sonnet-5-5",
      effort: "low",
      systemPrompt: "sys",
      tools: [],
      settingSources: [],
      strictMcpConfig: true,
      mcpServers: {},
      persistSession: false,
      includePartialMessages: true,
      outputFormat: { type: "json_schema", schema: { type: "object" } },
    });
    expect(o["env"]).toEqual({ PATH: "/bin", HOME: "/h" });
    expect(o["abortController"]).toBeInstanceOf(AbortController);
    expect(o).not.toHaveProperty("maxTurns");
    expect(o).not.toHaveProperty("resume");
    expect(ENV.ANTHROPIC_API_KEY).toBe("sk-ant-secret"); // the source env is not mutated
  });

  it("pushes text and base64 JPEG image blocks as SDK user messages", async () => {
    const { calls, queryFn } = fakeSdk();
    const q = createRealSdkFactory({ queryFn, env: ENV }).open(OPEN);
    q.push({ text: "plain" });
    q.push({ text: "look", imageJpegBase64: "QUJD" });
    await new Promise((r) => setTimeout(r, 5));
    expect(calls[0]!.prompts).toEqual([
      { type: "user", parent_tool_use_id: null, message: { role: "user", content: [{ type: "text", text: "plain" }] } },
      {
        type: "user",
        parent_tool_use_id: null,
        message: {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "QUJD" } },
            { type: "text", text: "look" },
          ],
        },
      },
    ]);
  });

  it("maps input_json_delta / text_delta to deltas and a success result to structured + per-turn usage", async () => {
    const { queryFn } = fakeSdk((_m, emit) => {
      emit({ type: "system", subtype: "init", tools: ["StructuredOutput"] });
      emit(delta(""));
      emit(delta('{"thought":"h'));
      emit({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", delta: { type: "text_delta", text: "x" } } });
      emit({ type: "stream_event", parent_tool_use_id: "sub", event: { type: "content_block_delta", delta: { type: "text_delta", text: "subagent" } } });
      emit({ type: "assistant", message: { content: [] } });
      emit(SUCCESS);
    });
    const q = createRealSdkFactory({ queryFn, env: ENV }).open(OPEN);
    const it = q.messages[Symbol.asyncIterator]();
    q.push({ text: "go" });
    expect(await take(it, 3)).toEqual([
      { kind: "delta", text: '{"thought":"h' },
      { kind: "delta", text: "x" },
      {
        kind: "result",
        structured: { thought: "hi" },
        usage: { inputTokens: 3, outputTokens: 90, cacheReadTokens: 2099, cacheWriteTokens: 12 },
      },
    ]);
  });

  it("success without structured_output falls back to parsing result, else bad_output", async () => {
    let n = 0;
    const { queryFn } = fakeSdk((_m, emit) => {
      n++;
      const { structured_output: _s, ...rest } = SUCCESS;
      emit(n === 1 ? rest : { ...rest, result: "not json" });
    });
    const q = createRealSdkFactory({ queryFn, env: ENV }).open(OPEN);
    const it = q.messages[Symbol.asyncIterator]();
    q.push({ text: "1" });
    const [a] = await take(it, 1);
    expect(a).toMatchObject({ kind: "result", structured: { thought: "hi" } });
    q.push({ text: "2" });
    const [b] = await take(it, 1);
    expect(b).toMatchObject({ kind: "error", code: "bad_output" });
  });

  it("error results become error events; rejected rate_limit_event gives usage_limit with resetsAt in ms", async () => {
    let n = 0;
    const { queryFn } = fakeSdk((_m, emit) => {
      n++;
      if (n === 1) {
        emit({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["boom"], usage: {} });
      } else {
        emit({ type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", resetsAt: 1_900_000_000 } });
        emit({ type: "result", subtype: "error_during_execution", is_error: true, errors: [], usage: {} });
      }
    });
    const q = createRealSdkFactory({ queryFn, env: ENV }).open(OPEN);
    const it = q.messages[Symbol.asyncIterator]();
    q.push({ text: "1" });
    const [a] = await take(it, 1);
    expect(a).toMatchObject({ kind: "error" });
    expect((a as { code?: string }).code).toBeUndefined();
    expect(String((a as { error: Error }).error.message)).toContain("boom");
    q.push({ text: "2" });
    const [b] = await take(it, 1);
    expect(b).toMatchObject({ kind: "error", code: "usage_limit", resetsAt: 1_900_000_000_000 });
  });

  it("allowed rate_limit_event resetsAt is still offered (without a code) for text-mapped limits", async () => {
    const { queryFn } = fakeSdk((_m, emit) => {
      emit({ type: "rate_limit_event", rate_limit_info: { status: "allowed_warning", resetsAt: 1_900_000_000 } });
      emit({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["usage limit reached"], usage: {} });
    });
    const q = createRealSdkFactory({ queryFn, env: ENV }).open(OPEN);
    const it = q.messages[Symbol.asyncIterator]();
    q.push({ text: "1" });
    const [a] = await take(it, 1);
    expect(a).toMatchObject({ kind: "error", resetsAt: 1_900_000_000_000 });
    expect((a as { code?: string }).code).toBeUndefined();
  });

  it("rate-limit state is reset after each result, so a later unrelated error is not a usage limit", async () => {
    let n = 0;
    const { queryFn } = fakeSdk((_m, emit) => {
      n++;
      if (n === 1) {
        emit({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 1_900_000_000 } });
        emit({ type: "result", subtype: "error_during_execution", is_error: true, errors: [], usage: {} });
      } else {
        emit({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["boom"], usage: {} });
      }
    });
    const q = createRealSdkFactory({ queryFn, env: ENV }).open(OPEN);
    const it = q.messages[Symbol.asyncIterator]();
    q.push({ text: "1" });
    expect((await take(it, 1))[0]).toMatchObject({ kind: "error", code: "usage_limit" });
    q.push({ text: "2" });
    const [b] = await take(it, 1);
    expect(b).toMatchObject({ kind: "error" });
    expect(b).not.toHaveProperty("code");
    expect(b).not.toHaveProperty("resetsAt");
  });

  it("redacts email addresses from turn errors (results and thrown)", async () => {
    let n = 0;
    const { queryFn } = fakeSdk((_m, emit, fail) => {
      n++;
      if (n === 1) emit({ type: "result", subtype: "error_during_execution", is_error: true, errors: ["auth failed for owner@example.com"], usage: {} });
      else fail(Object.assign(new Error("Not logged in as first.last@corp.example.org"), { status: 401 }));
    });
    const q = createRealSdkFactory({ queryFn, env: ENV }).open(OPEN);
    const it = q.messages[Symbol.asyncIterator]();
    q.push({ text: "1" });
    const [a] = await take(it, 1);
    q.push({ text: "2" });
    const [b] = await take(it, 1);
    const ea = (a as { error: Error }).error;
    const eb = (b as { error: Error & { status?: number } }).error;
    expect(ea.message).toBe("auth failed for [redacted]");
    expect(eb.message).toBe("Not logged in as [redacted]");
    expect(eb.status).toBe(401);
    expect(mapSdkError(eb).code).toBe("not_logged_in");
    expect(JSON.stringify(mapSdkError(eb))).not.toContain("@");
  });

  it("assistant message error fields give code hints", async () => {
    const { queryFn } = fakeSdk((_m, emit) => {
      emit({ type: "assistant", error: "model_not_found", message: { content: [] } });
      emit({ type: "result", subtype: "error_during_execution", is_error: true, errors: [], usage: {} });
    });
    const q = createRealSdkFactory({ queryFn, env: ENV }).open(OPEN);
    const it = q.messages[Symbol.asyncIterator]();
    q.push({ text: "1" });
    expect((await take(it, 1))[0]).toMatchObject({ kind: "error", code: "model_unavailable" });
  });

  it("a thrown stream error becomes one error event, then the stream ends", async () => {
    const { queryFn } = fakeSdk((_m, _emit, fail) => {
      fail(Object.assign(new Error("No conversation found with session ID: x"), { resetsAt: 1_900_000_000 }));
    });
    const q = createRealSdkFactory({ queryFn, env: ENV }).open(OPEN);
    const it = q.messages[Symbol.asyncIterator]();
    q.push({ text: "1" });
    const evs = await take(it, 5);
    expect(evs).toHaveLength(1);
    expect(evs[0]).toMatchObject({ kind: "error", resetsAt: 1_900_000_000_000 });
  });

  it("interrupt and close reach the SDK query", async () => {
    const { calls, queryFn } = fakeSdk();
    const q = createRealSdkFactory({ queryFn, env: ENV }).open(OPEN);
    await q.interrupt();
    q.close();
    expect(calls[0]!.interrupts).toBe(1);
    expect(calls[0]!.closed).toBe(true);
  });

  it("health uses control calls only, never pushes a prompt, and exposes no account identifiers", async () => {
    const { calls, queryFn } = fakeSdk();
    const h = await createRealSdkFactory({ queryFn, env: ENV }).health();
    expect(h).toEqual({
      loggedIn: true,
      authMode: "subscription",
      models: ["default", "claude-sonnet-5"],
      sdkVersion: SDK_VERSION,
      detail: "Claude Pro",
    });
    expect(JSON.stringify(h)).not.toMatch(/owner@example\.com|Org/);
    expect(calls[0]!.prompts).toEqual([]);
    expect(calls[0]!.closed).toBe(true);
    expect(calls[0]!.options).toMatchObject({ tools: [], settingSources: [], strictMcpConfig: true, mcpServers: {} });
    expect(calls[0]!.options["env"]).toEqual({ PATH: "/bin", HOME: "/h" });
  });

  it("health reports logged out when accountInfo fails or has no login", async () => {
    const failing = ((p: never) => {
      const q = fakeSdk().queryFn(p);
      return Object.assign(q, { accountInfo: async () => { throw new Error("Not logged in token=abcdefghijklmnopqrstuvwxyz123456"); } });
    }) as unknown as QueryFn;
    const h = await createRealSdkFactory({ queryFn: failing, env: ENV }).health();
    expect(h.loggedIn).toBe(false);
    expect(h.authMode).toBe("unknown");
    expect(h.models).toEqual(["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"]);
    expect(h.detail).not.toContain("abcdefghijklmnopqrstuvwxyz123456");

    const emailErr = ((p: never) =>
      Object.assign(fakeSdk().queryFn(p), { accountInfo: async () => { throw new Error("OAuth token expired for owner@example.com"); } })) as unknown as QueryFn;
    const he = await createRealSdkFactory({ queryFn: emailErr, env: ENV }).health();
    expect(he.detail).toContain("[redacted]");
    expect(he.detail).not.toContain("@");

    const empty = ((p: never) => Object.assign(fakeSdk().queryFn(p), { accountInfo: async () => ({}) })) as unknown as QueryFn;
    expect((await createRealSdkFactory({ queryFn: empty, env: ENV }).health()).loggedIn).toBe(false);
  });

  it("SDK_VERSION matches the pinned dependency", () => {
    const pkg = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8")) as {
      dependencies: Record<string, string>;
    };
    expect(pkg.dependencies["@anthropic-ai/claude-agent-sdk"]).toBe(SDK_VERSION);
  });
});

describe("toEpochMs", () => {
  it("converts unix seconds to ms and keeps ms", () => {
    expect(toEpochMs(1_900_000_000)).toBe(1_900_000_000_000);
    expect(toEpochMs(1_900_000_000_000)).toBe(1_900_000_000_000);
    expect(toEpochMs("2030-03-17T17:46:40Z")).toBe(Date.parse("2030-03-17T17:46:40Z"));
    expect(toEpochMs(undefined)).toBeUndefined();
    expect(toEpochMs(0)).toBeUndefined();
    expect(toEpochMs(Number.NaN)).toBeUndefined();
  });
});
