import { defineConfig } from "vitest/config"
import path from "path"

export default defineConfig({
  test: {
    globals: true,
    environment: "happy-dom",
    include: ["src/**/*.test.{ts,tsx}"],
    exclude: ["node_modules", "e2e"],
    setupFiles: [],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "lcov"],
      reportsDirectory: "coverage",
      // Coverage is measured over the shared business logic only. Route
      // handlers, React components and generated code are exercised by the
      // E2E suite instead.
      include: ["src/lib/**/*.{ts,tsx}"],
      exclude: ["src/lib/**/__tests__/**", "src/lib/**/*.test.{ts,tsx}"],
      // Slightly below the current baseline so routine changes do not fail the
      // build, while still catching a real regression.
      thresholds: {
        statements: 70,
        branches: 63,
        functions: 70,
        lines: 70,
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
})
