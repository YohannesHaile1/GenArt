// Vite dev-server plugin: mounts the local helper under /api/. Serve mode only; binds wherever
// Vite binds (vite.config.ts pins 127.0.0.1), and every request passes the origin check.
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { Plugin, ViteDevServer } from "vite";
import { ERROR_MESSAGES } from "../src/director/errorMessages";
import type { HealthStatus } from "../src/director/backend";
import { isAllowedRequest, isLoopbackAddress } from "./origin";
import { createRealSdkFactory, FALLBACK_MODELS, SDK_VERSION, type SdkFactory } from "./sdkAdapter";
import { SessionManager, TurnError } from "./session";
import { sendEvent, startHeartbeat, startSse } from "./sse";

export const MAX_BODY_BYTES = 2 * 1024 * 1024;
const HEALTH_TTL_MS = 60_000;
/** A logged-out or failed health result is cached briefly, so status polls don't each spawn a CLI process. */
export const HEALTH_NEGATIVE_TTL_MS = 15_000;
const SWEEP_MS = 60_000;
const EFFORTS = new Set(["low", "medium", "high"]);

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public body?: Record<string, unknown>,
  ) {
    super(message);
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  if (res.headersSent || res.writableEnded) return;
  const s = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", "Content-Length": Buffer.byteLength(s) });
  res.end(s);
}

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"]);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
      req.resume(); // drain so the client sees the 413 rather than a reset
      reject(new HttpError(413, "body too large"));
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    let tooBig = false;
    req.on("data", (c: Buffer) => {
      if (tooBig) return;
      size += c.length;
      if (size > MAX_BODY_BYTES) {
        tooBig = true;
        chunks.length = 0;
        return;
      }
      chunks.push(c);
    });
    req.on("error", reject);
    req.on("end", () => {
      if (tooBig) return reject(new HttpError(413, "body too large"));
      if (size === 0) return resolve({});
      try {
        const v: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        if (typeof v !== "object" || v === null || Array.isArray(v)) return reject(new HttpError(400, "body must be a JSON object"));
        resolve(v as Record<string, unknown>);
      } catch {
        reject(new HttpError(400, "invalid JSON"));
      }
    });
  });
}

const str = (b: Record<string, unknown>, k: string, optional = false): string | undefined => {
  const v = b[k];
  if (v === undefined && optional) return undefined;
  if (typeof v !== "string" || (!optional && v.length === 0)) throw new HttpError(400, `${k} must be a string`);
  return v;
};

export interface ArtistHelperOptions {
  factory?: SdkFactory;
  /** Clock for the health cache (tests). */
  now?: () => number;
  /**
   * Accept /api/* from non-loopback peers (e.g. `--host` on a trusted LAN). Off by default: the helper
   * drives the owner's Claude login, so only this machine may call it. The origin/host check still applies.
   */
  allowNonLoopback?: boolean;
}

export function artistHelper(opts: ArtistHelperOptions = {}): Plugin {
  const now = opts.now ?? Date.now;
  return {
    name: "artist-helper",
    apply: "serve",
    configureServer(server: ViteDevServer) {
      const factory = opts.factory ?? createRealSdkFactory();
      const sessions = new SessionManager(factory);
      let health: { at: number; value: HealthStatus } | null = null;
      let healthInFlight: Promise<HealthStatus> | null = null;

      const sweep = setInterval(() => sessions.sweepIdle(), SWEEP_MS);
      sweep.unref?.();
      const shutdown = () => {
        clearInterval(sweep);
        sessions.closeAll();
      };
      server.httpServer?.once("close", shutdown);
      const origClose = server.close.bind(server);
      server.close = async () => {
        shutdown();
        return origClose();
      };

      const boundPort = (): number => {
        const a = server.httpServer?.address();
        if (a && typeof a === "object") return (a as AddressInfo).port;
        return server.config.server.port ?? -1;
      };

      async function getHealth(): Promise<HealthStatus> {
        if (health && now() - health.at < (health.value.loggedIn ? HEALTH_TTL_MS : HEALTH_NEGATIVE_TTL_MS)) return health.value;
        healthInFlight ??= (async () => {
          let value: HealthStatus;
          try {
            const h = await factory.health();
            value = { ok: true, ...h };
          } catch {
            value = { ok: true, loggedIn: false, authMode: "unknown", models: FALLBACK_MODELS, sdkVersion: SDK_VERSION, detail: "health check failed" };
          }
          // A logged-out status is cached only briefly, so logging in shows up within HEALTH_NEGATIVE_TTL_MS.
          health = { at: now(), value };
          return value;
        })().finally(() => (healthInFlight = null));
        return healthInFlight;
      }

      async function handleTurn(res: ServerResponse, body: Record<string, unknown>): Promise<void> {
        const sessionId = str(body, "sessionId") as string;
        const text = str(body, "text") as string;
        const imageJpegBase64 = str(body, "imageJpegBase64", true);
        if (!sessions.has(sessionId)) throw new HttpError(404, "unknown session", { code: "aborted", message: ERROR_MESSAGES.aborted });

        startSse(res);
        const stopHeartbeat = startHeartbeat(res, 10_000);
        const live = () => !res.writableEnded && !res.destroyed;
        // res "close" fires on client disconnect; req "close" fires as soon as the body is read.
        res.on("close", () => {
          stopHeartbeat();
          if (!res.writableEnded) void sessions.interrupt(sessionId);
        });
        try {
          const r = await sessions.turn(sessionId, imageJpegBase64 ? { text, imageJpegBase64 } : { text }, (t) => {
            if (live()) sendEvent(res, "thought_delta", { text: t });
          });
          if (live()) sendEvent(res, "turn", { turn: r.turn, usage: r.usage });
        } catch (e) {
          const err = e instanceof TurnError ? e : new TurnError("internal");
          if (live())
            sendEvent(res, "error", {
              code: err.code,
              message: err.message,
              ...(err.resetsAt !== undefined ? { resetsAt: err.resetsAt } : {}),
            });
        } finally {
          stopHeartbeat();
          if (live()) res.end();
        }
      }

      async function route(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
        const method = req.method ?? "GET";
        const want = (m: string) => {
          if (method !== m) throw new HttpError(405, "method not allowed");
        };
        switch (path) {
          case "/api/health":
            want("GET");
            return sendJson(res, 200, await getHealth());
          case "/api/session": {
            want("POST");
            const b = await readJson(req);
            const model = str(b, "model") as string;
            const effort = str(b, "effort") as string;
            const systemPrompt = str(b, "systemPrompt") as string;
            const schema = b["schema"];
            if (!EFFORTS.has(effort)) throw new HttpError(400, "effort must be low, medium or high");
            if (typeof schema !== "object" || schema === null || Array.isArray(schema)) throw new HttpError(400, "schema must be an object");
            const sessionId = sessions.open({ model, effort: effort as "low" | "medium" | "high", systemPrompt, schema });
            return sendJson(res, 200, { sessionId });
          }
          case "/api/turn": {
            want("POST");
            return handleTurn(res, await readJson(req));
          }
          case "/api/interrupt": {
            want("POST");
            const id = str(await readJson(req), "sessionId") as string;
            if (!sessions.has(id)) throw new HttpError(404, "unknown session", { code: "aborted", message: ERROR_MESSAGES.aborted });
            await sessions.interrupt(id);
            return sendJson(res, 200, { ok: true });
          }
          case "/api/stop": {
            want("POST");
            sessions.stop(str(await readJson(req), "sessionId") as string);
            return sendJson(res, 200, { ok: true });
          }
          default:
            throw new HttpError(404, "not found");
        }
      }

      server.middlewares.use((req, res, next) => {
        const url = req.url ?? "";
        if (!url.startsWith("/api/")) return next();
        const path = url.split("?")[0] ?? url;
        if (!opts.allowNonLoopback && !isLoopbackAddress(req.socket?.remoteAddress)) {
          req.resume();
          return sendJson(res, 403, { error: "forbidden" });
        }
        const h: { origin?: string; host?: string } = {};
        if (typeof req.headers.origin === "string") h.origin = req.headers.origin;
        if (typeof req.headers.host === "string") h.host = req.headers.host;
        if (!isAllowedRequest(h, boundPort())) {
          req.resume();
          return sendJson(res, 403, { error: "forbidden" });
        }
        route(req, res, path).catch((e: unknown) => {
          if (e instanceof HttpError) return sendJson(res, e.status, e.body ?? { error: e.message });
          if (!res.headersSent) return sendJson(res, 500, { code: "internal", message: ERROR_MESSAGES.internal });
          if (!res.writableEnded) res.end();
        });
      });
    },
  };
}
