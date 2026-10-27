import type { Provenance } from "@sinew/domain";
import styles from "./ProvenanceBadge.module.css";

/** The shape differs per kind so it never relies on colour alone. */
const GLYPH: Readonly<Record<Provenance, string>> = { measured: "●", derived: "◐", estimated: "○" };

export interface ProvenanceBadgeProps {
  readonly provenance: Provenance;
  /** The localised word for the kind, supplied by the caller. */
  readonly label: string;
}

export function ProvenanceBadge({ provenance, label }: ProvenanceBadgeProps) {
  return (
    <span className={styles["badge"]} data-provenance={provenance}>
      <span aria-hidden="true">{GLYPH[provenance]}</span>
      {label}
    </span>
  );
}
