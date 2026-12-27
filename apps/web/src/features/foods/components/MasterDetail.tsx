import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useLocation, useSearchParams } from "react-router";
import styles from "../Foods.module.css";

/*
  Foods and Recipes on a wide desktop (SNW-4907): the list stays on the left and the open food or recipe on the right. Each is still its
  own address (`/foods`, `/foods/:id`, `/recipes/:id`); the pane only decides how they sit next to each other. Below the breakpoint the
  screens are what they always were: one at a time.
*/

/** The same width as the second column of the editor of a food: below it the pair would squeeze both. */
const WIDE = "(min-width: 90rem)";

/** True on a wide desktop window; read again when the window changes. Without `matchMedia` (a test) it is false. */
export function useWideDesktop(): boolean {
  const query = typeof window.matchMedia === "function" ? window.matchMedia(WIDE) : null;
  const [wide, setWide] = useState(query?.matches ?? false);
  useEffect(() => {
    if (query === null) return;
    const update = (): void => setWide(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [query]);
  return wide;
}

/** What the list asks for (search, order, filters) when it does not live in the address: with a food open the address is the food's. */
interface ListParams {
  readonly params: URLSearchParams;
  readonly set: (next: URLSearchParams) => void;
}
const ListParamsContext = createContext<ListParams | null>(null);

/** True for a list that sits beside a detail: it is one column, because the pane is narrow. */
export function useInPane(): boolean {
  return useContext(ListParamsContext) !== null;
}

/** The list's parameters: from the address on a screen of its own, from the pane when it sits beside a detail. */
export function useListParams(): readonly [URLSearchParams, (next: URLSearchParams) => void] {
  const pane = useContext(ListParamsContext);
  const [fromAddress, setFromAddress] = useSearchParams();
  return pane === null ? [fromAddress, (next) => setFromAddress(next, { replace: true })] : [pane.params, pane.set];
}

/** The list (`master`) and what is open (`detail`, or nothing) side by side. The list keeps its place and its search while the detail changes. */
export function MasterDetail({ master, detail, empty }: { readonly master: ReactNode; readonly detail: ReactNode; readonly empty: ReactNode }) {
  const initial = useLocation().search;
  const [params, setParams] = useState(() => new URLSearchParams(initial));
  const value = useMemo<ListParams>(() => ({ params, set: setParams }), [params]);
  return (
    <div className={styles["split"]}>
      <div className={styles["splitMaster"]}>
        <ListParamsContext.Provider value={value}>{master}</ListParamsContext.Provider>
      </div>
      <div className={styles["splitDetail"]}>{detail ?? <p className={styles["lead"]}>{empty}</p>}</div>
    </div>
  );
}
