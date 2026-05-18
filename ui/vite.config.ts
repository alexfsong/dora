import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const backend = process.env.DORA_SERVER_URL ?? "http://127.0.0.1:7474";

export default defineConfig({
  plugins: [react()],
  root: here,
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/status": backend,
      "/csrf": backend,
      "/index": backend,
      "/graph": backend,
      "/walkthrough": backend,
      "/narration": backend,
      "/chat": backend,
    },
  },
  build: {
    outDir: resolve(here, "dist"),
    emptyOutDir: true,
    sourcemap: true,
  },
});
