import { describe, it, expect } from "vitest";
import { isAllowedRequest, isLoopbackAddress } from "../../helper/origin";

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

describe("isLoopbackAddress", () => {
  it.each([
    ["127.0.0.1", true],
    ["127.0.0.2", true],
    ["::1", true],
    ["::ffff:127.0.0.1", true],
    ["192.168.1.20", false],
    ["10.0.0.5", false],
    ["::ffff:10.0.0.5", false],
    ["fe80::1", false],
    ["0.0.0.0", false],
    ["", false],
    [undefined, false],
  ])("%s -> %s", (a, ok) => {
    expect(isLoopbackAddress(a)).toBe(ok);
  });
});
