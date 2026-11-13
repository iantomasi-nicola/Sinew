import type { MealState, WorkoutState } from "./calendar";
import styles from "./Calendar.module.css";

/*
  The marks of a day, drawn by SHAPE first and by colour second: a circle is meals, a square is a workout, a triangle is a race, a dash is a
  skipped check-in, a tick is a check-in done; fill says how far it went. They are decoration for the eye (the words for a screen reader live on the cell), so every
  drawing is hidden from assistive technology.
*/

const STROKE = 1.5;

function Svg({ className, children }: { readonly className: string; readonly children: React.ReactNode }) {
  return (
    <svg className={`${styles["glyph"] ?? ""} ${className}`} viewBox="0 0 12 12" aria-hidden="true" focusable="false" strokeWidth={STROKE} strokeLinejoin="round" strokeLinecap="round">
      {children}
    </svg>
  );
}

export function MealGlyph({ state }: { readonly state: Exclude<MealState, "none"> }) {
  const cls = styles["meal"] ?? "";
  return (
    <Svg className={cls}>
      {state === "done" ? <circle cx="6" cy="6" r="5" fill="currentColor" stroke="none" /> : <circle cx="6" cy="6" r="4.25" fill="none" stroke="currentColor" />}
      {state === "partial" && <path d="M6 1.75a4.25 4.25 0 0 0 0 8.5Z" fill="currentColor" stroke="none" />}
      {state === "logged" && <circle cx="6" cy="6" r="1.5" fill="currentColor" stroke="none" />}
    </Svg>
  );
}

export function WorkoutGlyph({ state }: { readonly state: Exclude<WorkoutState, "none"> }) {
  const cls = styles["workout"] ?? "";
  return (
    <Svg className={cls}>
      {state === "done" ? <rect x="1" y="1" width="10" height="10" rx="2" fill="currentColor" stroke="none" /> : <rect x="1.75" y="1.75" width="8.5" height="8.5" rx="1.75" fill="none" stroke="currentColor" />}
      {state === "partial" && <path d="M1.75 1.75h4.25v8.5H1.75Z" fill="currentColor" stroke="none" />}
      {state === "missed" && <path d="M2.5 9.5 9.5 2.5" stroke="currentColor" fill="none" />}
      {state === "extra" && <rect x="4" y="4" width="4" height="4" rx="0.75" fill="currentColor" stroke="none" />}
    </Svg>
  );
}

export function RaceGlyph() {
  return (
    <Svg className={styles["race"] ?? ""}>
      <path d="M6 1.25 11 10.5H1Z" fill="currentColor" stroke="currentColor" />
    </Svg>
  );
}

export function SkipGlyph() {
  return (
    <Svg className={styles["skip"] ?? ""}>
      <rect x="1" y="5" width="10" height="2" rx="1" fill="currentColor" stroke="none" />
    </Svg>
  );
}

export function CheckGlyph() {
  return (
    <Svg className={styles["check"] ?? ""}>
      <path d="M2 6.5 5 9.5 10.5 2.5" fill="none" stroke="currentColor" />
    </Svg>
  );
}

/** A check-in still to make: a plus, so the row has its mark like the others (a circle would read as meals). */
export function AddGlyph() {
  return (
    <Svg className={styles["check"] ?? ""}>
      <path d="M6 2v8M2 6h8" fill="none" stroke="currentColor" />
    </Svg>
  );
}
