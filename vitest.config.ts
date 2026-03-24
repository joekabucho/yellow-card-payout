import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      all: true,
      include: [
        "lib/payouts/utils.ts",
        "lib/payouts/catalog.ts",
        "lib/psp/adapters.ts",
        "lib/middleware/rateLimit.ts",
        "lib/payouts/service-db.ts",
        "lib/queue/webhook-handler.ts",
        "lib/queue/reconciliation.ts",
      ],
      thresholds: {
        lines: 100,
        branches: 100,
        functions: 100,
        statements: 100,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
});
