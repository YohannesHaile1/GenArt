import type { Effort, Usage } from "../shared/types";

export type BackendErrorCode =
  | "not_logged_in"
  | "usage_limit"
  | "network"
  | "model_unavailable"
  | "bad_output"
  | "interrupted"
  | "aborted"
  | "internal"
  | "helper_down";

export class BackendError extends Error {
  constructor(
    public code: BackendErrorCode,
    message: string,
    public resetsAt?: number,
  ) {
    super(message);
    this.name = "BackendError";
  }
}

export interface HealthStatus {
  ok: boolean;
  loggedIn: boolean;
  authMode: "subscription" | "api_key" | "unknown";
  models: string[];
  sdkVersion?: string;
  detail?: string;
}

export interface SessionRef {
  id: string;
}

export interface ArtistBackend {
  health(): Promise<HealthStatus>;
  open(o: { model: string; effort: Effort; systemPrompt: string; schema: object }): Promise<SessionRef>;
  turn(
    s: SessionRef,
    /** image is raw base64 JPEG, NO data: prefix */
    msg: { text: string; image?: string },
    onThought: (delta: string) => void,
  ): Promise<{ turn: unknown; usage: Usage /* this turn only, not cumulative */ }>;
  interrupt(s: SessionRef): Promise<void>;
  close(s: SessionRef): Promise<void>;
}
