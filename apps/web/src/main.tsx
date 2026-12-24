import "./security/zod-policy";
import { StrictMode, startTransition } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { DataProvider } from "./data/AppData";
import { LocaleProvider } from "./i18n/LocaleProvider";
import { AppRoutes } from "./routes";
import { applyPalette, PaletteProvider, readStoredPalette } from "./theme/PaletteProvider";
import { DEFAULT_PALETTE } from "@sinew/tokens/palettes";

/** The data layer (IndexedDB, sync, Supabase) is its own chunk, kept out of the first download. */
const bootData = () =>
  import("./data/runtime")
    .then((runtime) => runtime.startBrowserRuntime(import.meta.env))
    .then((runtime) => {
      /* intervals.icu is read when the app opens and every 30 minutes (only if the person connected it): its own chunk, after the first paint. */
      void import("./features/icu/autosync").then((icu) => icu.startIcuAutoSync(runtime));
      /* The photos follow the records to the other devices, whatever screen is open: same treatment. */
      void import("./features/foods/photo/autosync").then((photos) => photos.startPhotoSync(runtime));
      return runtime;
    });

/*
  The download starts now, in parallel with the first screen's chunk: waiting for that screen to mount first put the two in a line
  (screen, then data layer, then the data), which was the longest chain before the first content. The screen shows a placeholder
  until it is ready, and the provider reports a failure, so the rejection is handled there.
*/
const booted = bootData();
booted.catch(() => undefined);

/* The service worker registers once the page has loaded, so its download and start never compete with the first content; an update can then be offered on any screen. */
const afterLoad = (): void => {
  void import("./pwa/browser");
  /* The message for a screen that cannot be downloaded has to be here before the network drops. */
  import("./routes/RouteError").catch(() => undefined);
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
