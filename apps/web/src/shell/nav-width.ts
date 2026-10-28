import { useCallback, useState, useSyncExternalStore } from "react";

/** The side navigation of tablets and desktops: icons only (`compact`) or icons and labels (`expanded`). */
export type NavWidth = "compact" | "expanded";

const STORAGE_KEY = "sinew.nav";
/** Without a choice of the person: expanded where a sidebar has room (desktop), compact on a tablet. Same breakpoint as the shell. */
const DESKTOP = "(min-width: 1100px)";

/** Storage can be blocked (private mode, policy): the menu still works, the choice just is not kept. */
export function readStoredWidth(): NavWidth | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "compact" || value === "expanded" ? value : null;
  } catch {
    return null;
  }
}

function writeStoredWidth(width: NavWidth): void {
  try {
    localStorage.setItem(STORAGE_KEY, width);
  } catch {
    // Not kept: the choice applies until the page is closed.
  }
}

function subscribeDesktop(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const query = window.matchMedia(DESKTOP);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const isDesktop = (): boolean => typeof window.matchMedia === "function" && window.matchMedia(DESKTOP).matches;

/** The width of the side navigation and the way to switch it; the person's choice wins over the default and is kept. */
export function useNavWidth(): { readonly width: NavWidth; readonly toggle: () => void } {
  const [chosen, setChosen] = useState<NavWidth | null>(readStoredWidth);
  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop, () => true);
  const width: NavWidth = chosen ?? (desktop ? "expanded" : "compact");
  const toggle = useCallback(() => {
    const next: NavWidth = width === "expanded" ? "compact" : "expanded";
    setChosen(next);
    writeStoredWidth(next);
  }, [width]);
  return { width, toggle };
}
