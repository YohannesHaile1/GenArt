import { describe, expect, it } from "vitest";
import { ScratchPool, clearBuffer, createBuffer, downsample, toRGBA8 } from "../../src/engine/buffer";

describe("createBuffer", () => {
  it("allocates zeroed RGBA data", () => {
    const b = createBuffer(4, 3);
    expect(b.data.length).toBe(48);
    expect(b.data.every((v) => v === 0)).toBe(true);
  });
});

describe("clearBuffer", () => {
  it("fills every pixel with colour and alpha 1", () => {
    const b = createBuffer(4, 3);
    clearBuffer(b, [1, 0, 0]);
    for (let i = 0; i < 12; i++) {
      expect([...b.data.subarray(i * 4, i * 4 + 4)]).toEqual([1, 0, 0, 1]);
    }
  });
  it("honours alpha", () => {
    const b = createBuffer(2, 2);
    clearBuffer(b, [0, 1, 0], 0.5);
    expect(b.data[3]).toBe(0.5);
    expect(b.data[15]).toBe(0.5);
  });
});

describe("toRGBA8", () => {
  it("sRGB-encodes linear values", () => {
    const b = createBuffer(1, 1);
    clearBuffer(b, [0.5, 0.5, 0.5]);
    const out = new Uint8ClampedArray(4);
    toRGBA8(b, out);
    expect(Math.abs(out[0]! - 188)).toBeLessThanOrEqual(1);
    expect(out[3]).toBe(255);
  });
  it("clamps out-of-range values", () => {
    const b = createBuffer(2, 1);
    b.data.set([2, -1, 5, 1, -3, 0.2, 0, 1]);
    const out = new Uint8ClampedArray(8);
    toRGBA8(b, out);
    expect(out[0]).toBe(255);
    expect(out[1]).toBe(0);
    expect(out[2]).toBe(255);
    expect(out[4]).toBe(0);
  });
});

describe("downsample", () => {
  it("box filters an 8x8 half white/half black image to 2x2", () => {
    const b = createBuffer(8, 8);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 4; x++) b.data.set([1, 1, 1, 1], (y * 8 + x) * 4);
    const d = downsample(b, 2);
    expect(d.width).toBe(2);
    expect(d.height).toBe(2);
    expect(d.data.length).toBe(16);
    expect(d.data[0]).toBeCloseTo(1);
    expect(d.data[4]).toBeCloseTo(0);
    expect(d.data[8]).toBeCloseTo(1);
    expect(d.data[12]).toBeCloseTo(0);
  });
  it("handles non-divisible sizes", () => {
    const b = createBuffer(10, 10);
    for (let y = 0; y < 10; y++) for (let x = 0; x < 5; x++) b.data.set([1, 1, 1, 1], (y * 10 + x) * 4);
    const d = downsample(b, 4);
    expect(d.width).toBe(4);
    expect(d.height).toBe(4);
    let sum = 0;
    for (let i = 0; i < 16; i++) sum += d.data[i * 4]!;
    expect(sum / 16).toBeCloseTo(0.5, 1);
  });
});

describe("ScratchPool", () => {
  it("returns stable, correctly sized arrays", () => {
    const p = new ScratchPool(4, 4);
    expect(p.layer().length).toBe(64);
    expect(p.mask().length).toBe(16);
    expect(p.layer()).toBe(p.layer());
    expect(p.mask()).toBe(p.mask());
    expect(p.temp(0).length).toBe(64);
    expect(p.temp(0)).toBe(p.temp(0));
    expect(p.temp(0)).not.toBe(p.temp(1));
  });
});
