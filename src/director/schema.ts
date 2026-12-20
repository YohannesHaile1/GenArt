import { MAX_POLY_POINTS } from "../engine/region";
const HEX = "^#[0-9a-fA-F]{6}$";
const BLEND = ["normal", "multiply", "screen", "overlay", "soft_light", "add", "lighten", "darken"];

const point = {
  type: "object",
  properties: { x: { type: "number" }, y: { type: "number" } },
  required: ["x", "y"],
};
const rect = {
  type: "object",
  properties: { x: { type: "number" }, y: { type: "number" }, w: { type: "number" }, h: { type: "number" } },
  required: ["x", "y", "w", "h"],
};
const region = {
  type: "object",
  description: "Where the op paints, in canvas units 0-100. Default all.",
  properties: {
    kind: { type: "string", enum: ["all", "rect", "ellipse", "polygon"] },
    rect,
    points: { type: "array", items: point, minItems: 3, maxItems: MAX_POLY_POINTS },
    feather: { type: "number", minimum: 0, maximum: 50 },
  },
  required: ["kind"],
};

const technique = {
  type: "object",
  properties: {
    name: { type: "string", pattern: "^[a-z][a-z0-9-]{0,31}$" },
    description: { type: "string" },
    params: { type: "array", items: { type: "string" } },
    steps: {
      type: "array",
      maxItems: 8,
      items: {
        type: "object",
        properties: {
          op: { type: "string" },
          region: { type: ["string", "object"] },
          params: { type: "object", additionalProperties: true },
          opacity: { type: ["string", "number"] },
          blend: { type: "string", enum: BLEND },
          seedOffset: { type: "integer" },
        },
        required: ["op", "params"],
      },
    },
  },
  required: ["name", "description", "params", "steps"],
};

export const ARTIST_TURN_SCHEMA: object = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  type: "object",
  properties: {
    stage: { type: "string", enum: ["interpret", "compose", "experiment", "evolve", "refine"] },
    thought: { type: "string", maxLength: 240 },
    palette: { type: "array", minItems: 2, maxItems: 8, items: { type: "string", pattern: HEX } },
    ops: {
      type: "array",
      maxItems: 8,
      items: {
        type: "object",
        properties: {
          op: { type: "string" },
          region,
          params: { type: "object", additionalProperties: true },
          opacity: { type: "number", minimum: 0, maximum: 1 },
          blend: { type: "string", enum: BLEND },
          seedOffset: { type: "integer" },
        },
        required: ["op", "params"],
      },
    },
    defineTechniques: { type: "array", maxItems: 4, items: technique },
    retireTechniques: { type: "array", items: { type: "string" } },
    requestLook: { type: "boolean" },
    changeDirection: {
      type: "object",
      properties: { reason: { type: "string", maxLength: 160 } },
      required: ["reason"],
    },
    freshStart: {
      type: "object",
      properties: { reason: { type: "string", maxLength: 160 } },
      required: ["reason"],
    },
    finish: {
      type: "object",
      properties: {
        verdict: {
          type: "object",
          properties: {
            rating: { type: "integer", minimum: 1, maximum: 5 },
            reason: { type: "string", maxLength: 240 },
          },
          required: ["rating", "reason"],
        },
      },
      required: ["verdict"],
    },
  },
  required: ["stage", "thought", "ops"],
};
