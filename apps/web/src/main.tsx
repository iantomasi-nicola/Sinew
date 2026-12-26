import { StrictMode, startTransition } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { DataProvider } from "./data/AppData";
import { AFTER_FIRST_SCREEN_MS, startLater } from "./startup-delay";
import { LocaleProvider } from "./i18n/LocaleProvider";
import { AppRoutes } from "./routes";
import { applyPalette, PaletteProvider, readStoredPalette } from "./theme/PaletteProvider";
import { DEFAULT_PALETTE } from "@sinew/tokens/palettes";

/** The data layer (IndexedDB, sync, Supabase) is its own chunk, kept out of the first download. */
const bootData = () =>
  import("./data/runtime")
    .then((runtime) => runtime.startBrowserRuntime(import.meta.env))
    .then((runtime) => {
      /* Sync of intervals.icu and photos, and the reminders: their own chunks, after the first paint. */
      void startLater(() => import("./data/background"), (background) => background.startBackground(runtime));
      return runtime;
    });

/*
  The download starts now, in parallel with the first screen's chunk: waiting for that screen to mount first put the two in a line
  (screen, then data layer, then the data), which was the longest chain before the first content. The screen shows a placeholder
  until it is ready, and the provider reports a failure, so the rejection is handled there.
*/
const booted = bootData();
booted.catch(() => undefined);

/* The service worker registers once the page has loaded and the first screen has had its time, so its download and start never compete with the first content; an update can then be offered on any screen. */
const afterLoad = (): void => {
  /* The on-screen keyboard: visible height and the «keyboard open» flag for the CSS of every screen. */
  void startLater(() => import("./shell/keyboard"), (keyboard) => keyboard.startKeyboardWatch());
  setTimeout(() => {
    void startLater(() => import("./pwa/browser"), (browser) => browser.updateStore.start());
    /* The message for a screen that cannot be downloaded has to be here before the network drops. */
    import("./routes/RouteError").catch(() => undefined);
  }, AFTER_FIRST_SCREEN_MS);
};
if (document.readyState === "complete") afterLoad();
else window.addEventListener("load", afterLoad, { once: true });

/* The palette is applied before the first paint so there is no flash of another colour. */
applyPalette(readStoredPalette() ?? DEFAULT_PALETTE);

const root = document.getElementById("root");
if (root === null) throw new Error("Missing #root element");
/*
  The first render is a transition: React then works in slices of about 5 ms and hands the thread back between them, so no single
  task is long enough to block input or count as blocking time, which a plain render (one uninterrupted task) would.
*/
const app = (
  <StrictMode>
    <PaletteProvider>
      <LocaleProvider>
        <DataProvider boot={() => booted}>
          <BrowserRouter>
            <AppRoutes />
          </BrowserRouter>
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>
  </StrictMode>
);
startTransition(() => createRoot(root).render(app));
