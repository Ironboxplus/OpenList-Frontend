import { defineConfig } from "vitest/config"
import solidPlugin from "vite-plugin-solid"
import os from "os"
import path from "path"

// Every test file builds its own jsdom and compiles its Solid tree. One worker
// per core (the default) leaves none to spare: on a 16-thread Windows box the
// manage pages' tests went past 5 s under the load of the others, failing at
// random. At most 8 workers, and a time limit that measures a hang, not load.
const workers = Math.max(1, Math.min(8, os.availableParallelism() - 1))

export default defineConfig({
  plugins: [solidPlugin() as any],
  resolve: {
    alias: {
      "~": path.resolve(__dirname, "src"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    maxWorkers: workers,
    minWorkers: 1,
    testTimeout: 30_000,
    hookTimeout: 30_000,
    // node:test suites run via `pnpm test:node`
    exclude: ["**/node_modules/**", "**/*.test.js"],
    setupFiles: ["./src/test-setup.ts"],
    deps: {
      optimizer: {
        web: {
          include: ["solid-js", "@solidjs/router"],
        },
      },
    },
  },
})
