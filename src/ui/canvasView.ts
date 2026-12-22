export function createCanvasView(container: HTMLElement, cssSize: number): { draw(bmp: ImageBitmap): void; element: HTMLCanvasElement } {
  const dpr = window.devicePixelRatio || 1;
  const element = document.createElement("canvas");
  element.width = Math.round(cssSize * dpr);
  element.height = Math.round(cssSize * dpr);
  element.style.width = `${cssSize}px`;
  element.style.height = `${cssSize}px`;
  container.appendChild(element);
  const ctx = element.getContext("2d");
  if (!ctx) throw new Error("2d context unavailable");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";

  let latest: ImageBitmap | null = null;
  let scheduled = false;

  const flush = (): void => {
    scheduled = false;
    const bmp = latest;
    latest = null;
    if (!bmp) return;
    ctx.drawImage(bmp, 0, 0, element.width, element.height);
    bmp.close();
  };

  return {
    element,
    draw(bmp) {
      if (latest) latest.close();
      latest = bmp;
      if (!scheduled) {
        scheduled = true;
        requestAnimationFrame(flush);
      }
    },
  };
}
