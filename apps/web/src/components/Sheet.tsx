import { Button } from "@sinew/ui";
import { useEffect, useId, useRef, type ReactNode } from "react";
import styles from "./Sheet.module.css";

export interface SheetProps {
  readonly title: string;
  /** The name of the close button («Close»). */
  readonly closeLabel: string;
  /** Asked by the close button, the Escape key and a tap on the dim area. The owner takes the sheet away (usually by going Back in the history). */
  readonly onClose: () => void;
  readonly children: ReactNode;
}

/**
 * A sheet over the screen it was opened from (a phone: rises from the bottom; larger screens: in the middle). The
 * screen below stays mounted and untouched. It is a native modal `<dialog>`: the browser keeps the focus inside, makes
 * the rest inert, closes on Escape; the sheet hands the focus back to the button that opened it. Whoever uses it gives the sheet
 * an address (a hash) so that Back closes it: the sheet exists only while that address is current.
 */
export function Sheet({ title, closeLabel, onClose, children }: SheetProps) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    // The sheet leaves with the React tree, after its element is already out of the page: the browser cannot give the focus back by itself then.
    const opener = document.activeElement;
    // A browser without the modal API (a test environment) still shows the sheet.
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");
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
          <h2 id={titleId} className={styles["title"]}>
            {title}
          </h2>
          <Button variant="text" onClick={onClose}>
            {closeLabel}
          </Button>
        </header>
        {children}
      </div>
    </dialog>
  );
}
