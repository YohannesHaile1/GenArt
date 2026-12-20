import { describe, expect, it } from "vitest";
import { ARTIST_TURN_SCHEMA } from "../../src/director/schema";

describe("ARTIST_TURN_SCHEMA", () => {
  const s = ARTIST_TURN_SCHEMA as { properties: Record<string, unknown>; required: string[] };
  it("orders properties and requires core fields", () => {
    expect(Object.keys(s.properties).slice(0, 2)).toEqual(["stage", "thought"]);
    expect(s.required).toEqual(["stage", "thought", "ops"]);
  });
  it("is small", () => {
    expect(JSON.stringify(ARTIST_TURN_SCHEMA).length).toBeLessThan(4000);
  });
});
