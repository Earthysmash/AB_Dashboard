import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `npm run dev` serves the UI on :5173 and forwards /api to a running console (run.py) on :8780.
// `npm run build` writes web/dist, which run.py serves - the finished console needs no Node.js.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: { port: 5173, proxy: { "/api": "http://127.0.0.1:8780" } },
  build: { outDir: "dist", emptyOutDir: true },
});
