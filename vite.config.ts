import { defineConfig } from "vite";
import { artistHelper } from "./helper/plugin";

export default defineConfig({
  server: { host: "127.0.0.1", port: 5173, strictPort: false },
  worker: { format: "es" },
  plugins: [artistHelper()],
});
