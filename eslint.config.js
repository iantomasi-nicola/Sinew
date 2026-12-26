import tseslint from "typescript-eslint";

/** Browser, network and storage globals that pure domain code must never touch. */
const IMPURE_GLOBALS = [
  "window", "document", "navigator", "location", "localStorage", "sessionStorage", "indexedDB",
  "fetch", "XMLHttpRequest", "WebSocket", "caches", "process", "Date", "Math",
].map((name) => ({ name, message: `Domain code is pure: inject ${name} from the caller.` }));

/** The science package is pure too, but it needs Math for its calculations. */
const SCIENCE_GLOBALS = IMPURE_GLOBALS.filter((g) => g.name !== "Math");

const UI_AND_IO_PACKAGES = ["react", "react-dom", "react-router", "react/*", "@supabase/*", "vite", "vite/*", "node:*", "fs", "path", "http", "https"];

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "spikes/**", "**/coverage/**", ".claude/**"] },
  ...tseslint.configs.recommended,
  {
    // packages/domain: no UI, network, storage, clock or randomness; no imports from apps.
    files: ["packages/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: UI_AND_IO_PACKAGES, message: "packages/domain must not depend on UI, network or storage." },
            { group: ["**/apps/**", "@sinew/web", "@sinew/web/*"], message: "Packages must not import from apps." },
          ],
        },
      ],
      "no-restricted-globals": ["error", ...IMPURE_GLOBALS],
    },
  },
  {
    // packages/science: pure calculations on top of the domain types only.
    files: ["packages/science/**/*.ts"],
    ignores: ["packages/science/**/*.test.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: [{ group: [...UI_AND_IO_PACKAGES, "**/apps/**", "@sinew/web", "@sinew/ui", "@sinew/tokens", "@sinew/tokens/*"], message: "packages/science must stay pure and depend only on the domain." }] },
      ],
      "no-restricted-globals": ["error", ...SCIENCE_GLOBALS],
    },
  },
  {
    // apps/web: may use the domain through its public entry point only.
    files: ["apps/web/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            { group: ["@sinew/domain/*", "!@sinew/domain/live-workout", "!@sinew/domain/intervals-icu", "**/packages/domain/**"], message: "Import from @sinew/domain (or one of its declared subpaths: live-workout, intervals-icu), not its internals." },
            { group: ["**/spikes/**"], message: "Spikes are throwaway code." },
          ],
        },
      ],
    },
  },
  {
    // tools/e2e: tests never read the real clock; every date comes from support/clock.ts (today, dayAt, nowMs), so the suite gives the same result on any day and hour (docs/TESTING.md).
    files: ["tools/e2e/**/*.ts"],
    ignores: ["tools/e2e/tests/support/clock.ts", "tools/e2e/tests/support/test.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']", message: "Do not read the real clock in e2e: use nowMs() from support/clock.ts (performance.now() for durations)." },
        { selector: "CallExpression[callee.property.name='newContext']", message: "Open another device with newDeviceContext() from support/test: a bare context runs on the real day, not on E2E_TODAY." },
        { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: "Do not read the real clock in e2e: use today() from support/clock.ts." },
      ],
    },
  },
  {
    // A spec takes `test` from support/test (it moves the browser's clock to E2E_TODAY); the bare Playwright one would leave the app on the real day while the fixtures use the fixed one.
    files: ["tools/e2e/tests/*.spec.ts", "tools/e2e/matrix/*.spec.ts"],
    rules: {
      "no-restricted-imports": ["error", { paths: [{ name: "@playwright/test", message: "Import test and expect from support/test: it applies E2E_TODAY to the browser clock." }] }],
    },
  },
);
