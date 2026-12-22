import { describe, expect, it } from "vitest";
import { ARTIST_TURN_SCHEMA } from "../../src/director/schema";

describe("ARTIST_TURN_SCHEMA", () => {
  const s = ARTIST_TURN_SCHEMA as { properties: Record<string, unknown>; required: string[] };
  it("orders properties and requires core fields", () => {
    expect(Object.keys(s.properties).slice(0, 2)).toEqual(["stage", "thought"]);
    expect(s.required).toEqual(["stage", "thought", "ops"]);
  });
  it("has no $schema keyword (the Claude CLI rejects the draft 2020-12 meta-schema ref)", () => {
    expect("$schema" in (ARTIST_TURN_SCHEMA as object)).toBe(false);
  });
  it("is small", () => {
    expect(JSON.stringify(ARTIST_TURN_SCHEMA).length).toBeLessThan(4000);
  });
  it("uses only allowed keywords and types every node", () => {
    const allowed = new Set(["type", "properties", "required", "items", "enum", "minItems", "maxItems", "maxLength", "minimum", "maximum", "additionalProperties", "pattern", "oneOf", "description"]);
    const bad: string[] = [];
    const walk = (n: unknown, path: string): void => {
      if (!n || typeof n !== "object") return;
      const node = n as Record<string, unknown>;
      for (const k of Object.keys(node)) if (!allowed.has(k)) bad.push(`${path}.${k}`);
      if (!("type" in node) && !("oneOf" in node)) bad.push(`${path}: no type`);
      if (node.properties) for (const [k, v] of Object.entries(node.properties as object)) walk(v, `${path}.${k}`);
      if (node.items) walk(node.items, `${path}[]`);
      if (Array.isArray(node.oneOf)) node.oneOf.forEach((v, i) => walk(v, `${path}|${i}`));
      if (node.additionalProperties && typeof node.additionalProperties === "object") walk(node.additionalProperties, `${path}.*`);
    };
    walk(ARTIST_TURN_SCHEMA, "$");
    expect(bad).toEqual([]);
  });
});
