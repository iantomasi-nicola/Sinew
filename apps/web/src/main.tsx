import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import "@sinew/tokens/tokens.css";
import "./styles/base.css";
import { DataProvider } from "./data/AppData";
import { LocaleProvider } from "./i18n/LocaleProvider";
import { router } from "./router";
import { applyPalette, PaletteProvider, readStoredPalette } from "./theme/PaletteProvider";
import { DEFAULT_PALETTE } from "@sinew/tokens/palettes";

/** The data layer (IndexedDB, sync, Supabase) is a separate chunk that loads after the first paint. */
const bootData = () => import("./data/runtime").then((runtime) => runtime.startBrowserRuntime(import.meta.env));

/* The service worker registers after the first paint, so an update can be offered on any screen. */
void import("./pwa/browser");

/* The palette is applied before the first paint so there is no flash of another colour. */
applyPalette(readStoredPalette() ?? DEFAULT_PALETTE);

const root = document.getElementById("root");
if (root === null) throw new Error("Missing #root element");
createRoot(root).render(
  <StrictMode>
    <PaletteProvider>
      <LocaleProvider>
        <DataProvider boot={bootData}>
          <RouterProvider router={router} />
        </DataProvider>
      </LocaleProvider>
    </PaletteProvider>
  </StrictMode>,
);
