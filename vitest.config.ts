import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["**/src/**/*.{test,spec}.ts"],
    exclude: ["**/dist/**", "**/node_modules/**", "test-fixtures/**"],
    server: {
      deps: {
        // Force Vite to leave Node 22+ builtins alone — its CJS-era builtin
        // list doesn't include `node:sqlite`.
        external: [/^node:sqlite$/],
      },
    },
  },
  ssr: {
    external: ["node:sqlite"],
  },
});
