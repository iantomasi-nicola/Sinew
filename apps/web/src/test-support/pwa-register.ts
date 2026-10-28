import type { UpdateHooks } from "../pwa/update-store";

/** Stand-in for vite-plugin-pwa's `registerSW` in tests: registers nothing, applies nothing. */
export const registerSW = (hooks?: Partial<UpdateHooks>): ((reloadPage?: boolean) => Promise<void>) => {
  void hooks;
  return async () => {};
};
