import type { Usage } from "../shared/types";
import { BackendError, type ArtistBackend, type BackendErrorCode, type HealthStatus, type SessionRef } from "./backend";
import { ERROR_MESSAGES } from "./errorMessages";
import { readSse } from "./sseClient";

const CODES = new Set<string>(Object.keys(ERROR_MESSAGES));

/** Browser client for the local helper (helper/plugin.ts), behind the same interface as the fake. */
export class HelperBackend implements ArtistBackend {
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(opts: { baseUrl?: string; fetch?: typeof fetch } = {}) {
    this.baseUrl = opts.baseUrl ?? "";
    this.fetchFn = opts.fetch ?? ((input, init) => globalThis.fetch(input, init));
  }

  private async request(path: string, init?: RequestInit): Promise<Response> {
    try {
      return await this.fetchFn(this.baseUrl + path, init);
    } catch {
      throw new BackendError("helper_down", ERROR_MESSAGES.helper_down);
    }
  }

  private post(path: string, body: unknown): Promise<Response> {
    return this.request(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  }

  private async failure(r: Response): Promise<BackendError> {
    let code: BackendErrorCode = "internal";
    try {
      const b = (await r.json()) as { code?: unknown };
      if (typeof b.code === "string" && CODES.has(b.code)) code = b.code as BackendErrorCode;
    } catch {
      /* body not JSON */
    }
    return new BackendError(code, ERROR_MESSAGES[code]);
  }

  async health(): Promise<HealthStatus> {
    try {
      const r = await this.request("/api/health", { method: "GET" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return (await r.json()) as HealthStatus;
    } catch (e) {
      const detail = e instanceof BackendError ? e.message : e instanceof Error ? e.message : "health check failed";
      return { ok: false, loggedIn: false, authMode: "unknown", models: [], detail };
    }
  }

  async open(o: Parameters<ArtistBackend["open"]>[0]): Promise<SessionRef> {
    const r = await this.post("/api/session", o);
    if (!r.ok) throw await this.failure(r);
    const b = (await r.json()) as { sessionId?: unknown };
    if (typeof b.sessionId !== "string") throw new BackendError("internal", ERROR_MESSAGES.internal);
    return { id: b.sessionId };
  }

  async turn(
    s: SessionRef,
    msg: { text: string; image?: string },
    onThought: (delta: string) => void,
  ): Promise<{ turn: unknown; usage: Usage }> {
    const body: Record<string, unknown> = { sessionId: s.id, text: msg.text };
    if (msg.image) body["imageJpegBase64"] = msg.image;
    const r = await this.post("/api/turn", body);
    if (r.status === 404) throw new BackendError("aborted", ERROR_MESSAGES.aborted);
    if (!r.ok) throw await this.failure(r);
    if (!r.body) throw new BackendError("network", ERROR_MESSAGES.network);
    try {
      for await (const { event, data } of readSse(r.body)) {
        const d = (data ?? {}) as Record<string, unknown>;
        if (event === "thought_delta") {
          if (typeof d["text"] === "string") onThought(d["text"]);
        } else if (event === "turn") {
          return { turn: d["turn"], usage: d["usage"] as Usage };
        } else if (event === "error") {
          const code = typeof d["code"] === "string" && CODES.has(d["code"]) ? (d["code"] as BackendErrorCode) : "internal";
          const message = typeof d["message"] === "string" ? d["message"] : ERROR_MESSAGES[code];
          throw new BackendError(code, message, typeof d["resetsAt"] === "number" ? d["resetsAt"] : undefined);
        }
      }
    } catch (e) {
      if (e instanceof BackendError) throw e;
      throw new BackendError("network", ERROR_MESSAGES.network);
    }
    throw new BackendError("network", ERROR_MESSAGES.network);
  }

  async interrupt(s: SessionRef): Promise<void> {
    const r = await this.post("/api/interrupt", { sessionId: s.id });
    if (!r.ok && r.status !== 404) throw await this.failure(r); // 404: session already gone
  }

  async close(s: SessionRef): Promise<void> {
    const r = await this.post("/api/stop", { sessionId: s.id });
    if (!r.ok && r.status !== 404) throw await this.failure(r);
  }
}
