// The ONLY file that imports the Agent SDK. Everything else talks to the SdkFactory seam.
// Option names and message shapes follow docs/notes/sdk-spike.md (SDK 0.3.353, verified live).
import { query, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import type { BackendErrorCode, HealthStatus } from "../src/director/backend";
import type { Effort, Usage } from "../src/shared/types";
import { mapSdkError } from "./errors";

export const SDK_VERSION = "0.3.353"; // pinned exactly in package.json
export const FALLBACK_MODELS = ["claude-sonnet-5-5", "claude-opus-5-5", "claude-haiku-5-5"];

export type UserMsg = { text: string; imageJpegBase64?: string };
export type SdkEvent =
  | { kind: "delta"; text: string } // text_delta or input_json_delta payload
  | { kind: "result"; structured: unknown; usage: Usage }
  /** code: a structured hint that overrides text mapping; resetsAt: epoch ms from structured rate-limit info. */
  | { kind: "error"; error: unknown; code?: BackendErrorCode; resetsAt?: number };

export interface SdkQuery {
  push(msg: UserMsg): void;
  interrupt(): Promise<void>;
  close(): void;
  messages: AsyncIterable<SdkEvent>;
}

export type OpenOpts = { model: string; effort: Effort; systemPrompt: string; schema: object };
export type HealthInfo = {
  loggedIn: boolean;
  authMode: HealthStatus["authMode"];
  models: string[];
  sdkVersion: string;
  detail?: string;
};

export interface SdkFactory {
  open(o: OpenOpts): SdkQuery;
  health(): Promise<HealthInfo>;
}

export type QueryFn = typeof query;

/** Normalises a reset time to epoch ms. Unix seconds (as in rate_limit_info.resetsAt) are scaled up. */
export function toEpochMs(v: unknown): number | undefined {
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? undefined : t;
  }
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return undefined;
  return v < 1e12 ? Math.round(v * 1000) : Math.round(v);
}

/** Copy of env with every ANTHROPIC_* var removed, so the subscription login is used, never an API key. */
export function childEnv(src: Record<string, string | undefined>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(src)) if (v !== undefined && !k.toUpperCase().startsWith("ANTHROPIC_")) env[k] = v;
  return env;
}

function inputQueue() {
  const buf: SDKUserMessage[] = [];
  let wake: (() => void) | null = null;
  let closed = false;
  return {
    push(m: SDKUserMessage) {
      if (closed) return;
      buf.push(m);
      wake?.();
    },
    close() {
      closed = true;
      wake?.();
    },
    async *iter(): AsyncGenerator<SDKUserMessage> {
      for (;;) {
        const m = buf.shift();
        if (m) {
          yield m;
          continue;
        }
        if (closed) return;
        await new Promise<void>((r) => (wake = r));
        wake = null;
      }
    },
  };
}

function toSdkUser(m: UserMsg): SDKUserMessage {
  const content: ({ type: "text"; text: string } | { type: "image"; source: { type: "base64"; media_type: "image/jpeg"; data: string } })[] = [];
  if (m.imageJpegBase64) content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: m.imageJpegBase64 } });
  content.push({ type: "text", text: m.text });
  return { type: "user", parent_tool_use_id: null, message: { role: "user", content } } as SDKUserMessage;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (typeof v === "object" && v !== null ? (v as Rec) : {});

/** result.usage is per turn (spike #11), so it is used as-is. */
function toUsage(u: unknown): Usage {
  const r = rec(u);
  return {
    inputTokens: num(r["input_tokens"]),
    outputTokens: num(r["output_tokens"]),
    cacheReadTokens: num(r["cache_read_input_tokens"]),
    cacheWriteTokens: num(r["cache_creation_input_tokens"]),
  };
}

const ASSISTANT_ERROR_CODES: Record<string, BackendErrorCode> = {
  authentication_failed: "not_logged_in",
  oauth_org_not_allowed: "not_logged_in",
  rate_limit: "usage_limit",
  model_not_found: "model_unavailable",
  overloaded: "network",
  server_error: "network",
};

const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g;
/** Removes email-like substrings (account identifiers) from text that may leave the helper. */
export function redactEmails(t: string): string {
  return t.replace(EMAIL, "[redacted]");
}

/** A copy of an SDK error with emails redacted from its message; name and status are kept for mapping. */
function sanitizeError(e: unknown): unknown {
  if (typeof e === "string") return redactEmails(e);
  const r = rec(e);
  if (typeof r["message"] !== "string") return e;
  const out = new Error(redactEmails(r["message"])) as Error & { status?: number };
  if (typeof r["name"] === "string") out.name = r["name"];
  if (typeof r["status"] === "number") out.status = r["status"];
  return out;
}

/** Structured reset time on a thrown SDK error, if it carries one. */
function errorResetsAt(e: unknown): number | undefined {
  const r = rec(e);
  const info = rec(r["rate_limit_info"]);
  return toEpochMs(r["resetsAt"] ?? r["resets_at"] ?? info["resetsAt"]);
}

const DEFAULT_SESSION_OPTIONS = {
  tools: [] as string[],
  settingSources: [] as [],
  strictMcpConfig: true,
  mcpServers: {},
  persistSession: false,
};

export function createRealSdkFactory(deps: {
  queryFn?: QueryFn;
  env?: Record<string, string | undefined>;
  healthTimeoutMs?: number;
} = {}): SdkFactory {
  const queryFn = deps.queryFn ?? query;
  const env = () => childEnv(deps.env ?? process.env);

  return {
    open(o) {
      const input = inputQueue();
      const abortController = new AbortController();
      const q = queryFn({
        prompt: input.iter(),
        options: {
          ...DEFAULT_SESSION_OPTIONS,
          model: o.model,
          effort: o.effort,
          systemPrompt: o.systemPrompt,
          includePartialMessages: true,
          outputFormat: { type: "json_schema", schema: o.schema as Record<string, unknown> },
          abortController, // used only by close()
          env: env(),
        },
      });

      async function* messages(): AsyncGenerator<SdkEvent> {
        let rateLimit: { status?: string; resetsAt?: number } = {};
        let hint: BackendErrorCode | undefined;
        try {
          for await (const raw of q) {
            const m = rec(raw);
            switch (m["type"]) {
              case "stream_event": {
                if (m["parent_tool_use_id"]) break;
                const d = rec(rec(m["event"])["delta"]);
                const text = d["type"] === "input_json_delta" ? d["partial_json"] : d["type"] === "text_delta" ? d["text"] : undefined;
                if (typeof text === "string" && text) yield { kind: "delta", text };
                break;
              }
              case "rate_limit_event": {
                const info = rec(m["rate_limit_info"]);
                const status = typeof info["status"] === "string" ? info["status"] : undefined;
                const resetsAt = toEpochMs(info["resetsAt"]);
                rateLimit = { ...(status ? { status } : {}), ...(resetsAt !== undefined ? { resetsAt } : {}) };
                break;
              }
              case "assistant": {
                const code = typeof m["error"] === "string" ? ASSISTANT_ERROR_CODES[m["error"]] : undefined;
                if (code) hint = code;
                break;
              }
              case "result": {
                const turnHint = hint;
                const turnRateLimit = rateLimit;
                hint = undefined;
                rateLimit = {}; // rate-limit state belongs to the turn it arrived in
                if (m["subtype"] === "success" && !m["is_error"]) {
                  let structured = m["structured_output"];
                  if (structured === undefined && typeof m["result"] === "string") {
                    try {
                      structured = JSON.parse(m["result"]);
                    } catch {
                      structured = undefined;
                    }
                  }
                  if (structured === undefined) {
                    yield { kind: "error", error: new Error("result had no structured output"), code: "bad_output" };
                  } else {
                    yield { kind: "result", structured, usage: toUsage(m["usage"]) };
                  }
                  break;
                }
                const errs = Array.isArray(m["errors"]) ? m["errors"].filter((x): x is string => typeof x === "string") : [];
                const error = new Error(redactEmails(errs.length ? errs.join("; ") : String(m["subtype"] ?? "error")));
                const rejected = turnRateLimit.status === "rejected";
                const code: BackendErrorCode | undefined =
                  m["subtype"] === "error_max_structured_output_retries" ? "bad_output" : rejected ? "usage_limit" : turnHint;
                yield {
                  kind: "error",
                  error,
                  ...(code ? { code } : {}),
                  ...(turnRateLimit.resetsAt !== undefined ? { resetsAt: turnRateLimit.resetsAt } : {}),
                };
                break;
              }
            }
          }
        } catch (e) {
          const resetsAt = errorResetsAt(e) ?? rateLimit.resetsAt;
          yield { kind: "error", error: sanitizeError(e), ...(hint ? { code: hint } : {}), ...(resetsAt !== undefined ? { resetsAt } : {}) };
        }
      }

      const stream = messages();
      return {
        push: (msg) => input.push(toSdkUser(msg)),
        interrupt: async () => {
          await q.interrupt();
        },
        close: () => {
          input.close();
          try {
            q.close();
          } finally {
            abortController.abort();
          }
        },
        messages: stream,
      };
    },

    async health() {
      // Control calls only: no user message is ever pushed, so no prompt and no usage.
      const input = inputQueue();
      const q = queryFn({
        prompt: input.iter(),
        options: { ...DEFAULT_SESSION_OPTIONS, env: env() },
      });
      const timeout = deps.healthTimeoutMs ?? 20000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timedOut = new Promise<never>((_r, rej) => {
        timer = setTimeout(() => rej(new Error("health check timed out")), timeout);
      });
      try {
        let loggedIn = false;
        let authMode: HealthInfo["authMode"] = "unknown";
        let detail: string | undefined;
        try {
          const a = await Promise.race([q.accountInfo(), timedOut]);
          // Only non-identifying fields are read: never email or organization.
          const sub = typeof a.subscriptionType === "string" && a.subscriptionType ? a.subscriptionType : undefined;
          const keySource = typeof a.apiKeySource === "string" && a.apiKeySource !== "none" ? a.apiKeySource : undefined;
          if (sub && (a.apiProvider === undefined || a.apiProvider === "firstParty")) {
            loggedIn = true;
            authMode = "subscription";
            detail = sub;
          } else if (keySource) {
            loggedIn = true;
            authMode = "api_key";
          } else if (typeof a.tokenSource === "string" && a.tokenSource) {
            loggedIn = true;
          }
        } catch (e) {
          detail = mapSdkError(sanitizeError(e)).detail;
        }
        let models = FALLBACK_MODELS;
        if (loggedIn) {
          try {
            const list = await Promise.race([q.supportedModels(), timedOut]);
            const vals = list.map((x) => x.value).filter((v): v is string => typeof v === "string" && v.length > 0);
            if (vals.length) models = vals;
          } catch {
            /* keep fallback list */
          }
        }
        return { loggedIn, authMode, models, sdkVersion: SDK_VERSION, ...(detail ? { detail } : {}) };
      } finally {
        clearTimeout(timer);
        input.close();
        try {
          q.close();
        } catch {
          /* already closed */
        }
      }
    },
  };
}
