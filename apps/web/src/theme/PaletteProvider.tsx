import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { DEFAULT_PALETTE, PALETTE_IDS, type PaletteId } from "@sinew/tokens/palettes";

const STORAGE_KEY = "sinew.palette";

export function isPaletteId(value: unknown): value is PaletteId {
  return typeof value === "string" && (PALETTE_IDS as readonly string[]).includes(value);
}

/** Storage can be blocked (private mode, policy): the app must work without it. */
export function readStoredPalette(): PaletteId | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return isPaletteId(value) ? value : null;
  } catch {
    return null;
  }
}

/** Applies the palette to the document and keeps the browser UI colour in step with the page, which is the lowest surface. */
export function applyPalette(id: PaletteId): void {
  document.documentElement.dataset["palette"] = id;
  const page = getComputedStyle(document.documentElement).getPropertyValue("--color-surface-container-lowest").trim();
  if (page !== "") document.querySelector('meta[name="theme-color"]')?.setAttribute("content", page);
}

interface PaletteContextValue {
  readonly palette: PaletteId;
  readonly setPalette: (id: PaletteId) => void;
}

const PaletteContext = createContext<PaletteContextValue | null>(null);

export function PaletteProvider({ children, initial }: { readonly children: ReactNode; readonly initial?: PaletteId }) {
  const [palette, setPaletteState] = useState<PaletteId>(() => initial ?? readStoredPalette() ?? DEFAULT_PALETTE);
  const setPalette = useCallback((id: PaletteId) => {
    setPaletteState(id);
    applyPalette(id);
    try {
      localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // Not persisted: the choice still applies until the page is closed.
    }
  }, []);
  const value = useMemo(() => ({ palette, setPalette }), [palette, setPalette]);
  return <PaletteContext value={value}>{children}</PaletteContext>;
}

export function usePalette(): PaletteContextValue {
  const value = useContext(PaletteContext);
  if (value === null) throw new Error("usePalette must be used inside PaletteProvider");
  return value;
}
