import type { ProgressPhoto } from "@sinew/domain";
import { useState } from "react";
import { Switch } from "@sinew/ui";
import { useCatalog } from "../../../i18n/catalog";
import { fill } from "../../checkin/format";
import { PHOTOS_MESSAGES } from "./messages";
import { PhotoImage } from "./PhotoImage";
import styles from "./Photos.module.css";

/** Where the cut starts: the middle, so both pictures are visible. */
const START = 50;

/**
 * The two compared photos on top of each other: the later one is cut at a position the person moves with the slider (keyboard
 * included), over the earlier one, with an optional grid of thirds to line the body up. The picture is the same thumbnail as everywhere.
 */
export function Overlay({ before, after, alt }: { readonly before: ProgressPhoto; readonly after: ProgressPhoto; readonly alt: (photo: ProgressPhoto) => string }) {
  const t = useCatalog(PHOTOS_MESSAGES);
  const [cut, setCut] = useState(START);
  const [grid, setGrid] = useState(false);
  const unavailable = t("photos.unavailable");
  return (
    <div className={styles["overlay"]}>
      <div className={styles["stack"]} data-testid="overlay" style={{ "--cut": `${String(cut)}%` } as React.CSSProperties}>
        <PhotoImage photo={before} alt={alt(before)} unavailable={unavailable} />
        <div className={styles["top"]}>
          <PhotoImage photo={after} alt={alt(after)} unavailable={unavailable} />
        </div>
        <span className={styles["handle"]} aria-hidden="true" />
        {grid && <span className={styles["grid3"]} data-testid="overlay-grid" aria-hidden="true" />}
      </div>
      <label className={styles["sliderRow"]}>
        <span>{fill(t("photos.overlay.slider"), { value: cut })}</span>
        <input
          className={styles["slider"]}
          type="range"
          min={0}
          max={100}
          step={1}
          value={cut}
          aria-label={t("photos.overlay.sliderLabel")}
          onChange={(event) => setCut(Number(event.target.value))}
        />
      </label>
      <Switch checked={grid} onChange={setGrid}>
        {t("photos.overlay.grid")}
      </Switch>
    </div>
  );
}
