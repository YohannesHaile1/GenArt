import { WorkerEngineClient } from "../director/workerEngineClient";
import { createCanvasView } from "./canvasView";

// Temporary demo (P1-T4). P2-T1 removes noise_test and must switch this to `fill` with rng-derived colors.
const app = document.querySelector<HTMLDivElement>("#app");
if (app) {
  app.innerHTML = "<h1>Pixel Artist</h1>";
  const stage = document.createElement("div");
  app.appendChild(stage);
  const view = createCanvasView(stage, 256);

  const engine = new WorkerEngineClient();
  engine.onFrame((bmp) => { if (bmp) view.draw(bmp); });
  const ready = engine.init({ size: 256, seed: 42 });

  const paint = document.createElement("button");
  paint.textContent = "Paint test";
  paint.addEventListener("click", () => {
    paint.disabled = true;
    void (async () => {
      await ready;
      for (let round = 1; round <= 20; round++) {
        await engine.runOps({ round, calls: [{ op: "noise_test", params: {} }], palette: [], techniques: [] });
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
