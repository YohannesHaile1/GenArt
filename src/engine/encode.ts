import { toRGBA8, type PixelBuffer } from "./buffer";

// Browser only. `bitmap` is synchronous so the worker can post a frame from inside onFrame.
export interface Encoder {
  bitmap(b: PixelBuffer): ImageBitmap;
  jpeg(b: PixelBuffer, size: number, quality: number): Promise<Blob>;
  png(b: PixelBuffer, size: number): Promise<Blob>;
}

export function createBrowserEncoder(): Encoder {
  let canvas: OffscreenCanvas | null = null;
  let rgba: Uint8ClampedArray<ArrayBuffer> | null = null;
  return {
    bitmap(b) {
      if (!canvas || canvas.width !== b.width || canvas.height !== b.height) {
        canvas = new OffscreenCanvas(b.width, b.height);
        rgba = new Uint8ClampedArray(b.width * b.height * 4);
      }
      const ctx = canvas.getContext("2d");
      if (!ctx || !rgba) throw new Error("2d context unavailable");
      toRGBA8(b, rgba);
      ctx.putImageData(new ImageData(rgba, b.width, b.height), 0, 0);
      return canvas.transferToImageBitmap();
    },
    jpeg() { return Promise.reject(new Error("jpeg encoding not implemented until P2-T7")); },
    png() { return Promise.reject(new Error("png encoding not implemented until P2-T7")); },
  };
}
