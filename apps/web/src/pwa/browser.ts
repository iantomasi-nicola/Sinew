import { registerSW } from "virtual:pwa-register";
import { createUpdateStore } from "./update-store";

/** The app's one update store, bound to the real service worker. Importing this module registers it. */
export const updateStore = createUpdateStore(({ onNeedRefresh, onRegisteredSW, onRegisterError }) =>
  registerSW({ immediate: true, onNeedRefresh, onRegisteredSW, onRegisterError }),
);
