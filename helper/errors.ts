import type { BackendErrorCode } from "../src/director/backend";
import { ERROR_MESSAGES } from "../src/director/errorMessages";

function scrub(t: string): string {
  return t
    .replace(/\b(sk|pk)-[A-Za-z0-9_-]{8,}/g, "[redacted]")
    .replace(/bearer\s+\S+/gi, "[redacted]")
    .replace(/(authorization|x-api-key|api[_-]?key|access[_-]?token|refresh[_-]?token|token)["':= ]+\S+/gi, "[redacted]")
    .replace(/[A-Za-z0-9+/_=-]{24,}/g, "[redacted]");
}

const MIN_PLAUSIBLE = Date.UTC(2020, 0, 1);
const plausible = (t: number) => !Number.isNaN(t) && t >= MIN_PLAUSIBLE && t <= Date.now() + 366 * 24 * 3600 * 1000;

function parseResetsAt(text: string): number | undefined {
  const iso = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/.exec(text);
  if (iso) {
    const t = Date.parse(iso[0]);
    if (plausible(t)) return t;
  }
  const m = /resets?(?: at)?\s+([^.\n]+)/i.exec(text);
  if (m && m[1]) {
    const t = Date.parse(m[1].trim());
    if (plausible(t)) return t;
  }
  return undefined;
}

export function mapSdkError(e: unknown): {
  code: BackendErrorCode;
  message: string;
  resetsAt?: number;
  detail?: string;
} {
  const obj = typeof e === "object" && e !== null ? (e as Record<string, unknown>) : {};
  const text =
    typeof e === "string" ? e : typeof obj["message"] === "string" ? (obj["message"] as string) : "";
  const name = typeof obj["name"] === "string" ? (obj["name"] as string) : "";
  const status = typeof obj["status"] === "number" ? (obj["status"] as number) : undefined;
  const mk = (code: BackendErrorCode, resetsAt?: number) => {
    const r: { code: BackendErrorCode; message: string; resetsAt?: number; detail?: string } = {
      code,
      message: ERROR_MESSAGES[code],
    };
    const raw = scrub(status !== undefined ? `${text} (status ${status})`.trim() : text);
    if (raw) r.detail = raw.slice(0, 300);
    if (resetsAt !== undefined) r.resetsAt = resetsAt;
    return r;
  };

  if (name === "AbortError" || /\babort/i.test(text)) return mk("aborted");
  if (/log ?in|\bauth(?!or)|\bunauthori|credential/i.test(text) || status === 401) return mk("not_logged_in");
  if (/\brate\b|rate[ _-]?limit|usage limit|quota|\b429\b/i.test(text) || status === 429)
    return mk("usage_limit", parseResetsAt(text));
  if (/ECONN|ENOTFOUND|network|fetch failed/i.test(text)) return mk("network");
  if (/model/i.test(text) && /not (found|available)/i.test(text)) return mk("model_unavailable");
  return mk("internal");
}
