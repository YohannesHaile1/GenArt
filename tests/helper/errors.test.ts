import { describe, it, expect } from "vitest";
import { mapSdkError } from "../../helper/errors";
import { ERROR_MESSAGES } from "../../src/director/errorMessages";

describe("ERROR_MESSAGES", () => {
  it("exact copy", () => {
    expect(ERROR_MESSAGES.not_logged_in).toBe(
      "Claude isn't logged in on this computer. Open a terminal, run `claude`, log in, then press Retry.",
    );
    expect(ERROR_MESSAGES.usage_limit).toBe("Your Claude usage limit has been reached.");
    expect(ERROR_MESSAGES.network).toBe("Couldn't reach Claude. Check your connection, then press Retry.");
    expect(ERROR_MESSAGES.model_unavailable).toBe("That model isn't available on your plan. Pick another in settings.");
    expect(ERROR_MESSAGES.bad_output).toBe("The artist's reply couldn't be read.");
    expect(ERROR_MESSAGES.interrupted).toBe("The turn was interrupted.");
    expect(ERROR_MESSAGES.aborted).toBe("The session was closed.");
    expect(ERROR_MESSAGES.internal).toBe("Something went wrong in the helper.");
    expect(ERROR_MESSAGES.helper_down).toBe("The local helper isn't running. Start the studio with `npm run studio`.");
  });
});

describe("mapSdkError", () => {
  it.each([
    ["Invalid credentials", "not_logged_in"],
    ["Please log in", "not_logged_in"],
    ["authentication_failed", "not_logged_in"],
    ["rate limit exceeded", "usage_limit"],
    ["HTTP 429", "usage_limit"],
    ["quota exhausted", "usage_limit"],
    ["connect ECONNREFUSED 1.2.3.4", "network"],
    ["getaddrinfo ENOTFOUND api", "network"],
    ["fetch failed", "network"],
    ["model claude-x not found", "model_unavailable"],
    ["The model is not available", "model_unavailable"],
    ["boom", "internal"],
  ])("%s -> %s", (msg, code) => {
    expect(mapSdkError(new Error(msg)).code).toBe(code);
    expect(mapSdkError(msg).code).toBe(code);
  });
  it("abort", () => {
    const e = new Error("The operation was aborted");
    e.name = "AbortError";
    expect(mapSdkError(e).code).toBe("aborted");
  });
  it("parses ISO reset time", () => {
    const r = mapSdkError(new Error("Usage limit reached. Resets at 2026-12-18T20:40:00Z"));
    expect(r.code).toBe("usage_limit");
    expect(r.resetsAt).toBe(Date.parse("2026-12-18T20:40:00Z"));
  });
  it("handles junk", () => {
    expect(mapSdkError(null).code).toBe("internal");
    expect(mapSdkError({ message: "rate limit" }).code).toBe("usage_limit");
  });
});
