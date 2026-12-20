import type { BackendErrorCode } from "./backend";

export const ERROR_MESSAGES: Record<BackendErrorCode, string> = {
  not_logged_in: "Claude isn't logged in on this computer. Open a terminal, run `claude`, log in, then press Retry.",
  usage_limit: "Your Claude usage limit has been reached.",
  network: "Couldn't reach Claude. Check your connection, then press Retry.",
  model_unavailable: "That model isn't available on your plan. Pick another in settings.",
  bad_output: "The artist's reply couldn't be read.",
  interrupted: "The turn was interrupted.",
  aborted: "The session was closed.",
  internal: "Something went wrong in the helper.",
  helper_down: "The local helper isn't running. Start the studio with `npm run studio`.",
};
