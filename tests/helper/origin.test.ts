import { describe, it, expect } from "vitest";
import { isAllowedRequest } from "../../helper/origin";

describe("isAllowedRequest", () => {
  const P = 5173;
  it.each([
    [{ origin: "http://127.0.0.1:5173" }, true],
    [{ origin: "http://localhost:5173" }, true],
    [{ origin: "http://localhost:5173", host: "evil.com" }, true],
    [{ host: "127.0.0.1:5173" }, true],
    [{ host: "localhost:5173" }, true],
    [{ origin: "http://evil.com" }, false],
    [{ origin: "http://evil.com", host: "127.0.0.1:5173" }, false],
    [{ origin: "http://127.0.0.1:5174" }, false],
    [{ origin: "https://127.0.0.1:5173" }, false],
    [{ origin: "http://127.0.0.1.evil.com:5173" }, false],
    [{ host: "127.0.0.1:9999" }, false],
    [{ host: "evil.com" }, false],
    [{}, false],
    [{ origin: "" }, false],
  ])("%j -> %s", (h, ok) => {
    expect(isAllowedRequest(h, P)).toBe(ok);
  });
});
