import { defineConfig } from "vitest/config";

// Some tests here are deliberately heavy (years of data, property tests over many cases). A fixed 5 s limit made them fail
// when the machine was busy (CI on two cores, several builds at once), while the result they check was right.
export default defineConfig({ test: { testTimeout: 60_000 } });
