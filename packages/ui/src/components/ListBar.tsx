import { useEffect, useId, useRef, type ReactNode } from "react";
import { Select } from "./Select";
import { VisuallyHidden } from "./VisuallyHidden";
import styles from "./ListBar.module.css";

export interface ListBarSort {
  /** Names the select for assistive technology; it is not drawn. */
  readonly label: string;
  readonly value: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly onChange: (value: string) => void;
}

export interface ListBarProps {
  /** The search field: its label is the accessible name (not drawn: the placeholder says it to the eye). */
  readonly search: {
    readonly label: string;
    readonly value: string;
    readonly onChange: (value: string) => void;
    readonly placeholder?: string;
    readonly name?: string;
  };
  /** Toggles that narrow the list (`Chip`s), in one row under the field. */
  readonly filters?: { readonly label: string; readonly children: ReactNode };
  /** The order, one compact select at the end of the last row. */
  readonly sort?: ListBarSort;
  /** What the list shows now (a count, a hint): at the start of the last row, announced when it changes. */
  readonly status?: ReactNode;
}

/**
 * The one bar above every list that can be searched (Foods, Recipes, Pantry): the field, then the filters, then a line with
 * what is shown and the order. Three screens used to have three arrangements of the same three things.
 */
export function ListBar({ search, filters, sort, status }: ListBarProps) {
  const sortId = useId();
  const input = useRef<HTMLInputElement>(null);
  // «/» goes to the search from anywhere on the screen, as in the tools a keyboard person already knows (not while typing, not with a sheet open).
  useEffect(() => {
    function onKey(event: KeyboardEvent): void {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;
      if (document.querySelector("dialog[open]") !== null) return;
      event.preventDefault();
      input.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div className={styles["bar"]}>
      <label className={styles["search"]}>
        <VisuallyHidden>{search.label}</VisuallyHidden>
        <svg className={styles["glass"]} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M10.8 17.6a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6ZM15.6 15.6 20 20" />
        </svg>
        <input
          ref={input}
          className={styles["input"]}
          type="search"
          name={search.name}
          autoComplete="off"
          enterKeyHint="search"
          placeholder={search.placeholder ?? search.label}
          value={search.value}
          onChange={(event) => search.onChange(event.target.value)}
        />
      </label>
      {filters !== undefined && (
        <div className={styles["filters"]} role="group" aria-label={filters.label}>
          {filters.children}
        </div>
      )}
      {(status !== undefined || sort !== undefined) && (
        <div className={styles["line"]}>
          {status !== undefined && (
            <p className={styles["status"]} role="status">
              {status}
            </p>
          )}
          {sort !== undefined && (
            <label className={styles["sort"]} htmlFor={sortId}>
              <VisuallyHidden>{sort.label}</VisuallyHidden>
              <Select id={sortId} variant="quiet" fit value={sort.value} onChange={(event) => sort.onChange(event.target.value)}>
                {sort.options.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </Select>
            </label>
          )}
        </div>
      )}
    </div>
  );
}
