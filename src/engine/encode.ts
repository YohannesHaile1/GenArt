import { downsample, toRGBA8, type PixelBuffer } from "./buffer";

// Browser only. `bitmap` is synchronous so the worker can post a frame from inside onFrame.
export interface Encoder {
  bitmap(b: PixelBuffer): ImageBitmap;
  jpeg(b: PixelBuffer, size: number, quality: number): Promise<Blob>;
  png(b: PixelBuffer, size: number): Promise<Blob>;
}

function ctx2d(c: OffscreenCanvas): OffscreenCanvasRenderingContext2D {
  const ctx = c.getContext("2d");
  if (!ctx) throw new Error("2d context unavailable");
  return ctx;
}

export function createBrowserEncoder(): Encoder {
  let canvas: OffscreenCanvas | null = null;
  let image: ImageData | null = null;

  /** Paint the buffer into the reused canvas (display resolution). */
  function paint(b: PixelBuffer): OffscreenCanvas {
    if (!canvas || !image || canvas.width !== b.width || canvas.height !== b.height) {
      canvas = new OffscreenCanvas(b.width, b.height);
      image = new ImageData(b.width, b.height);
    }
    toRGBA8(b, image.data);
    ctx2d(canvas).putImageData(image, 0, 0);
    return canvas;
  }

  return {
    bitmap(b) {
      return paint(b).transferToImageBitmap();
    },
    async jpeg(b, size, quality) {
      // Box-filter first when shrinking; it is cleaner than the canvas scaler.
      const src = size < b.width ? downsample(b, size) : b;
      const c = new OffscreenCanvas(src.width, src.height);
      const img = new ImageData(src.width, src.height);
      toRGBA8(src, img.data);
      ctx2d(c).putImageData(img, 0, 0);
      return c.convertToBlob({ type: "image/jpeg", quality });
    },
    async png(b, size) {
      const src = paint(b);
      const out = new OffscreenCanvas(size, size);
      const ctx = ctx2d(out);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(src, 0, 0, size, size);
      return out.convertToBlob({ type: "image/png" });
    },
  };
}
