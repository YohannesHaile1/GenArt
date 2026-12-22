import type { Region } from "../shared/types";

export function fmtTime(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export function fmtPct(p: number): string {
  return `${Math.round(p)}%`;
}

export function fmtTokens(n: number): string {
  if (n >= 1_000_000) return `${Math.round(n / 100_000) / 10}M`;
  if (n >= 1000) return `${Math.round(n / 1000)}k`;
  return String(Math.round(n));
}

export function describeRegion(r: Region | undefined): string {
  if (!r || r.kind === "all") return "whole canvas";
  if (r.kind === "polygon") return "outlined shape";
  const { x, y, w, h } = r.rect;
  const cx = Math.round(x + w / 2);
  const cy = Math.round(y + h / 2);
  if (r.kind === "ellipse") return `ellipse around (${cx}, ${cy})`;
  if (y >= 60 && h <= 40) return "lower third";
  if (y + h <= 40) return "upper third";
  if (x <= 5 && w >= 95 && Math.abs(h - 50) <= 5) {
    if (y <= 5) return "upper half";
    if (y + h >= 95) return "lower half";
  }
  if (x + w <= 50) return "left side";
  if (x >= 50) return "right side";
  return `around (${cx}, ${cy})`;
}
