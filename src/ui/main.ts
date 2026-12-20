import { WorkerEngineClient } from "../director/workerEngineClient";
import { createRng } from "../shared/rng";
import { createCanvasView } from "./canvasView";

// Temporary demo: paints random flat fills with seeded colors.
const app = document.querySelector<HTMLDivElement>("#app");
if (app) {
  app.innerHTML = "<h1>Pixel Artist</h1>";
  const stage = document.createElement("div");
  app.appendChild(stage);
  const view = createCanvasView(stage, 256);

  const engine = new WorkerEngineClient();
  engine.onFrame((bmp) => { if (bmp) view.draw(bmp); });
  const ready = engine.init({ size: 256, seed: 42 });

  const rng = createRng(42);
  const paint = document.createElement("button");
  paint.textContent = "Paint test";
  paint.addEventListener("click", () => {
    paint.disabled = true;
    void (async () => {
      await ready;
      const hex = (): string => `#${Math.floor(rng.next() * 0x1000000).toString(16).padStart(6, "0")}`;
      for (let round = 1; round <= 20; round++) {
        const x = rng.int(0, 60), y = rng.int(0, 60);
        const region = { kind: "ellipse" as const, rect: { x, y, w: rng.int(20, 40), h: rng.int(20, 40) }, feather: 8 };
        await engine.runOps({ round, calls: [{ op: "fill", region, params: { color: hex() } }], palette: [], techniques: [] });
      }
      paint.disabled = false;
    })();
  });

  let count = 0;
  const counter = document.createElement("button");
  counter.textContent = "Clicks: 0";
  counter.addEventListener("click", () => { counter.textContent = `Clicks: ${++count}`; });

  app.append(paint, counter);
}
