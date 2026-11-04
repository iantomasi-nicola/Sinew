import { Icon } from "../../icons/Icon";
import { fill } from "../pantry/format";
import type { MealPlace } from "./clipboard";
import type { Controls } from "./controls";
import styles from "./MealPlan.module.css";

/** The two icon buttons of a meal: Copy (the meal goes to the clipboard) and Paste (the clipboard is added to this meal). Real buttons: Tab, Enter and Space work. */
export function MealClip({ controls, place, reveal }: { readonly controls: Controls; readonly place: MealPlace; readonly reveal: boolean }) {
  const { format, clip } = controls;
  const meal = format.meal(place, true);
  const copy = fill(format.t("clip.copy"), { meal });
  const paste = fill(format.t("clip.paste"), { meal });
  return (
    <>
      <button type="button" className={styles["iconLink"]} data-reveal={reveal || undefined} aria-label={copy} title={copy} onClick={() => controls.copyMeal(place)}>
        <Icon name="copy" />
      </button>
      <button type="button" className={styles["iconLink"]} data-reveal={reveal || undefined} disabled={clip === null} aria-label={paste} title={paste} onClick={() => void controls.pasteMeal(place)}>
        <Icon name="paste" />
      </button>
    </>
  );
}
