import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const rootDir = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  envDir: false,
  resolve: {
    alias: {
      "@": path.resolve(rootDir, "src"),
    },
  },
  test: {
    globals: true,
    maxWorkers: 2,
    environment: "node",
    // lib/env validates the public Supabase vars at import; any test that
    // transitively pulls in the client chain (mocked or not) needs them present
    // so env.ts doesn't throw. Dummy values — tests mock the actual client.
    env: {
      NEXT_PUBLIC_SUPABASE_URL: "http://localhost:54321",
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "test-publishable-anon-key",
    },
    testTimeout: 30000,
    // @merqo/ui's next and auth entries import extensionless `next/server`,
    // which Node's ESM loader rejects; inlining lets Vite resolve it.
    server: { deps: { inline: [/@merqo\/ui/] } },
    setupFiles: ["./test/setup.ts"],
    include: [
      "test/**/*.{test,spec}.{ts,tsx}",
      "src/**/*.test.{ts,tsx}",
      "eslint.config.test.ts",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "lcov", "json-summary", "cobertura"],
      include: ["src/**/*.ts", "src/**/*.tsx", "public/**/*.js"],
      exclude: ["**/*.test.{ts,tsx}", "**/*.d.ts"],
      thresholds: { statements: 80, branches: 80, functions: 80, lines: 80 },
    },
  },
});
