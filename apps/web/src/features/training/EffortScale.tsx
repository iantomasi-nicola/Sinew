import { EFFORT_MAX, EFFORT_MIN } from "@sinew/domain";
import { Chip } from "@sinew/ui";
import styles from "./EffortScale.module.css";

const LEVELS = Array.from({ length: EFFORT_MAX - EFFORT_MIN + 1 }, (_, i) => EFFORT_MIN + i);

/** The effort of a whole session as ten one-tap levels. Tapping the chosen level again takes it back (`onChoose(null)`). Used after a guided workout and on Today. */
export function EffortScale({ value, onChoose, label }: { readonly value: number | null; readonly onChoose: (rpe: number | null) => void; readonly label: string }) {
  return (
    <div className={styles["scale"]} role="group" aria-label={label}>
      {LEVELS.map((level) => (
        <Chip key={level} selected={value === level} onToggle={() => onChoose(value === level ? null : level)}>
          {String(level)}
        </Chip>
      ))}
    </div>
  );
}
