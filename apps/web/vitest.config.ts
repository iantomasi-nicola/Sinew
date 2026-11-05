import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // The service-worker registration is a build-time virtual module; tests use a stub that never registers.
  resolve: { alias: { "virtual:pwa-register": fileURLToPath(new URL("./src/test-support/pwa-register.ts", import.meta.url)) } },
  test: { environment: "jsdom", css: true, setupFiles: ["./vitest.setup.ts"], testTimeout: 30_000 },
});
