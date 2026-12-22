import type { HealthStatus } from "../../director/backend";

/** Visible fix-it text for the Studio, or "" when the helper is ready. */
export function helperFixText(s: Pick<HealthStatus, "ok" | "loggedIn">): string {
  if (!s.ok) return "The helper isn't running. Start it with `npm run studio` in the project folder; this page will pick it up within a few seconds.";
  if (!s.loggedIn) return "Claude isn't logged in. Run `claude` in a terminal and log in; this page will pick it up within a few seconds.";
  return "";
}
