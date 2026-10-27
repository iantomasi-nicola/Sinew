import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import "@sinew/tokens/tokens.css";
import "./styles/base.css";
import { LocaleProvider } from "./i18n/LocaleProvider";
import { router } from "./router";
import { applyPalette, PaletteProvider, readStoredPalette } from "./theme/PaletteProvider";
import { DEFAULT_PALETTE } from "@sinew/tokens/palettes";

/* The palette is applied before the first paint so there is no flash of another colour. */
applyPalette(readStoredPalette() ?? DEFAULT_PALETTE);

const root = document.getElementById("root");
if (root === null) throw new Error("Missing #root element");
createRoot(root).render(
  <StrictMode>
    <PaletteProvider>
      <LocaleProvider>
        <RouterProvider router={router} />
      </LocaleProvider>
    </PaletteProvider>
  </StrictMode>,
);
