export type LinearColor = [number, number, number];
type Vec3 = [number, number, number];

export function srgbEncode(v: number): number {
  return v <= 0.0031308 ? 12.92 * v : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

export function srgbDecode(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}

export function hexToLinear(hex: string): LinearColor {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) throw new Error("bad color");
  const ch = (i: number): number => srgbDecode(parseInt(hex.slice(i, i + 2), 16) / 255);
  return [ch(1), ch(3), ch(5)];
}

export function linearToHex(c: LinearColor): string {
  const byte = (v: number): string => {
    const clamped = Math.min(1, Math.max(0, v));
    return Math.round(srgbEncode(clamped) * 255).toString(16).padStart(2, "0");
  };
  return `#${byte(c[0])}${byte(c[1])}${byte(c[2])}`;
}

export function linearToOklab(c: LinearColor): Vec3 {
  const [r, g, b] = c;
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function oklabToLinear(lab: Vec3): LinearColor {
  const [L, a, b] = lab;
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function oklabToOklch(lab: Vec3): Vec3 {
  const [L, a, b] = lab;
  let h = (Math.atan2(b, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  if (h >= 360) h = 0;
  return [L, Math.hypot(a, b), h];
}

export function oklchToOklab(lch: Vec3): Vec3 {
  const [L, C, h] = lch;
  const rad = (h * Math.PI) / 180;
  return [L, C * Math.cos(rad), C * Math.sin(rad)];
}

export function mixOklab(a: LinearColor, b: LinearColor, t: number): LinearColor {
  const la = linearToOklab(a);
  const lb = linearToOklab(b);
  return oklabToLinear([
    la[0] + (lb[0] - la[0]) * t,
    la[1] + (lb[1] - la[1]) * t,
    la[2] + (lb[2] - la[2]) * t,
  ]);
}
