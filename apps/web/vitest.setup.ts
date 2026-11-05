import { cleanup, configure } from "@testing-library/react";
import { afterEach } from "vitest";

// Screens load their chunks on demand and open IndexedDB-like stores: on a busy machine (CI, several agents building)
// the default 1 s wait of findBy*/waitFor was too short and made correct tests fail now and then.
configure({ asyncUtilTimeout: 10_000 });

afterEach(() => {
  cleanup();
  localStorage.clear();
});
