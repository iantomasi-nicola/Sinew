import type { Provenance } from "@sinew/domain";
import styles from "./ProvenanceBadge.module.css";

/**
 * The shape differs per kind so it never relies on colour alone: full disc (measured), half disc (derived), ring (estimated).
 * Drawn as SVG on a 24 px grid, so no font can turn it into something else.
 */
function Mark({ provenance }: { readonly provenance: Provenance }) {
  return (
    <svg className={styles["mark"]} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="12" cy="12" r="8" fill={provenance === "measured" ? "currentColor" : "none"} stroke="currentColor" strokeWidth="2.5" />
      {provenance === "derived" && <path d="M12 4a8 8 0 0 0 0 16z" fill="currentColor" />}
    </svg>
  );
}

export interface ProvenanceBadgeProps {
  readonly provenance: Provenance;
  /** The localised word for the kind, supplied by the caller. */
  readonly label: string;
}

export function ProvenanceBadge({ provenance, label }: ProvenanceBadgeProps) {
  return (
    <span className={styles["badge"]} data-provenance={provenance}>
      <Mark provenance={provenance} />
      {label}
    </span>
  );
}
