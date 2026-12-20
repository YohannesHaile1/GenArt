import type { BackendErrorCode } from "../src/director/backend";
import { ERROR_MESSAGES } from "../src/director/errorMessages";

function parseResetsAt(text: string): number | undefined {
  const iso = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?/.exec(text);
  if (iso) {
    const t = Date.parse(iso[0]);
    if (!Number.isNaN(t)) return t;
  }
  const m = /resets?(?: at)?\s+([^.\n]+)/i.exec(text);
  if (m && m[1]) {
    const t = Date.parse(m[1].trim());
    if (!Number.isNaN(t)) return t;
  }
  return undefined;
}

export function mapSdkError(e: unknown): { code: BackendErrorCode; message: string; resetsAt?: number } {
  const obj = typeof e === "object" && e !== null ? (e as Record<string, unknown>) : {};
  const text =
    typeof e === "string" ? e : typeof obj["message"] === "string" ? (obj["message"] as string) : "";
  const name = typeof obj["name"] === "string" ? (obj["name"] as string) : "";
  const status = typeof obj["status"] === "number" ? (obj["status"] as number) : undefined;
  const mk = (code: BackendErrorCode, resetsAt?: number) => {
    const r: { code: BackendErrorCode; message: string; resetsAt?: number } = {
      code,
      message: ERROR_MESSAGES[code],
    };
    if (resetsAt !== undefined) r.resetsAt = resetsAt;
    return r;
  };

  if (name === "AbortError" || /\babort/i.test(text)) return mk("aborted");
  if (/log ?in|auth|credential/i.test(text) || status === 401) return mk("not_logged_in");
  if (/\brate\b|rate[ _-]?limit|usage limit|quota|429/i.test(text) || status === 429)
    return mk("usage_limit", parseResetsAt(text));
  if (/ECONN|ENOTFOUND|network|fetch failed/i.test(text)) return mk("network");
  if (/model/i.test(text) && /not (found|available)/i.test(text)) return mk("model_unavailable");
  return mk("internal");
}
