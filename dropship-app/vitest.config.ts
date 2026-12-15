import { defineConfig } from "vitest/config";

// Unit tests for the backend library in app/lib. Kept separate from
// vite.config.ts so the React Router plugin (and its dev-server setup) never
// loads during tests. tsconfig.json defines no path aliases, so imports in
// the tests are plain relative paths.
export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    restoreMocks: true,
    // Module-level config (e.g. the AliExpress gateway) reads process.env at
    // import time; keep tests independent of the developer's .env.
    env: {
      NODE_ENV: "test",
    },
  },
});
