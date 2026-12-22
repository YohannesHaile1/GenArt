// Browser only (also usable inside the engine worker): smooth PNG upscale.
export async function upscalePng(png: Blob, size: number): Promise<Blob> {
  const bmp = await createImageBitmap(png);
  try {
    const out = new OffscreenCanvas(size, size);
    const ctx = out.getContext("2d");
    if (!ctx) throw new Error("2d context unavailable");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(bmp, 0, 0, size, size);
    return await out.convertToBlob({ type: "image/png" });
  } finally {
    bmp.close();
  }
}
