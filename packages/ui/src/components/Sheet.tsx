import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { IconButton } from "./Button";
import styles from "./Sheet.module.css";

export interface SheetProps {
  readonly title: string;
  /** What the title is about, in a quiet line under it (a day, a count). */
  readonly subtitle?: string;
  /** Badges and the like, in one row under the title (the origin of the item, a state). */
  readonly meta?: ReactNode;
  /** The name of the close button («Close»). */
  readonly closeLabel: string;
  /** Asked by the close button, the Escape key and a tap on the dim area. The owner takes the sheet away (usually by going Back in the history). */
  readonly onClose: () => void;
  /** The actions of the sheet (an `ActionBar`): they stay in view while the body scrolls. */
  readonly actions?: ReactNode;
  /**
   * The sheet is for typing: with a mouse or a keyboard as the main pointer the first text field has the focus at opening, so the
   * first key goes into it. On a touch screen it does not (the keyboard would rise over the sheet before the person chose to type).
   */
  readonly focusField?: boolean;
  readonly children: ReactNode;
}

/**
 * A sheet over the screen it was opened from (a phone: rises from the bottom; larger screens: in the middle). The
 * screen below stays mounted and untouched. It is a native modal `<dialog>`: the browser keeps the focus inside, makes
 * the rest inert, closes on Escape; the sheet hands the focus back to the button that opened it. Whoever uses it gives the sheet
 * an address (a hash or a query) so that Back closes it: the sheet exists only while that address is current.
 *
 * Three fixed parts: the heading (title, what it is about, close), the body that scrolls, and the actions that never scroll away.
 */
const INTERACTIVE = "a[href], button, input, select, textarea, summary, [tabindex]";

export function Sheet({ title, subtitle, meta, closeLabel, onClose, actions, focusField = false, children }: SheetProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  // Read once, when the sheet opens: asking again later must not move the focus the person has since put somewhere else.
  const focusAtOpening = useRef(focusField);
  // A body that scrolls and holds nothing to focus (a list of keys, a long explanation) cannot be scrolled with the keyboard: it becomes a tab stop.
  const [scrollsAlone, setScrollsAlone] = useState(false);

  useEffect(() => {
    const element = body.current;
    if (element === null) return;
    const measure = (): void => setScrollsAlone(element.scrollHeight > element.clientHeight && element.querySelector(INTERACTIVE) === null);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    // The sheet leaves with the React tree, after its element is already out of the page: the browser cannot give the focus back by itself then.
    const opener = document.activeElement;
    // A browser without the modal API (a test environment) still shows the sheet.
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");
    // The focus starts on the sheet itself (it is named by its title), not on the first button: no ring on «Close» at opening.
    element.focus({ preventScroll: true });
    if (focusAtOpening.current && typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches) {
      body.current?.querySelector<HTMLElement>("input:not([type=hidden], [type=radio], [type=checkbox], [disabled]), textarea:not([disabled])")?.focus({ preventScroll: true });
    }
    return () => {
      if (typeof element.close === "function") element.close();
      else element.removeAttribute("open");
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className={styles["sheet"]}
      aria-labelledby={titleId}
      tabIndex={-1}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className={styles["panel"]}>
        <header className={styles["head"]}>
          <div className={styles["heading"]}>
            <h2 id={titleId} className={styles["title"]}>
              {title}
            </h2>
            {subtitle !== undefined && <p className={styles["subtitle"]}>{subtitle}</p>}
            {meta !== undefined && <div className={styles["meta"]}>{meta}</div>}
          </div>
          <IconButton label={closeLabel} onClick={onClose}>
            <svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" aria-hidden="true">
              <path d="M5 5l10 10M15 5L5 15" />
            </svg>
          </IconButton>
        </header>
        <div ref={body} className={styles["body"]} {...(scrollsAlone ? { tabIndex: 0 } : {})}>
          {children}
        </div>
        {actions !== undefined && <footer className={styles["foot"]}>{actions}</footer>}
      </div>
    </dialog>
  );
}
