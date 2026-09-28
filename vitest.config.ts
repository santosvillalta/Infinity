import { defineConfig } from "vitest/config";
import path from "node:path";
export default defineConfig({
  css: { postcss: { plugins: [] } },
  test: { environment: "node", include: ["src/**/*.test.ts", "config/**/*.test.ts", "tests/**/*.test.ts"], fileParallelism: false, setupFiles: ["tests/db/env-setup.ts"] },
  resolve: { alias: { "@": path.resolve(__dirname, "src"), "@config": path.resolve(__dirname, "config") } },
});
