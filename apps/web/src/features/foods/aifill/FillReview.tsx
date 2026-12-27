import type { Provenance } from "@sinew/domain";
import { ActionBar, Button, EmptyState, ProvenanceBadge } from "@sinew/ui";
import { useId, useState } from "react";
import styles from "./FillReview.module.css";

/** One proposal of the AI, already formatted for reading. */
export interface FillItem {
  readonly id: string;
  /** What changes: «Energy». */
  readonly field: string;
  /** «fills in» or «corrects a value»: the two are never confused. */
  readonly kind: "fill" | "correct";
  /** `null` when every row of the list does the same thing and the list says it once. */
  readonly kindLabel: string | null;
  /** The value today; `null` when the field is empty. */
  readonly current: string | null;
  readonly proposed: string;
  /** The model's own confidence, in words, when it gave one. */
  readonly confidence: string | null;
  /** The model's one-line reason, when it gave one. */
  readonly reason: string | null;
  /** How the value is known: scanned (measured), read off a label or reference record (derived) or an AI estimate; `provenanceLabel` says it in words. */
  readonly provenance: Provenance;
  readonly provenanceLabel: string;
  /** Why it does not start selected («numbers do not add up», «the two models disagree»); `null` when nothing is wrong. */
  readonly warning: string | null;
}

export interface FillReviewLabels {
  readonly title: string;
  readonly counter: (selected: number, total: number) => string;
  readonly acceptAll: string;
  readonly rejectAll: string;
  readonly apply: string;
  readonly discard: string;
  /** Said of a field with no value today. */
  readonly empty: string;
  readonly emptyTitle: string;
  readonly emptyBody: string;
}

export interface FillReviewProps {
  readonly items: readonly FillItem[];
  /** What the proposals have in common (the model's confidence and reason), said once instead of on every row. */
  readonly summary?: string | null;
  readonly labels: FillReviewLabels;
  /** Receives exactly the selected ids, in the order of `items`. Writes nothing itself. */
  readonly onConfirm: (selected: readonly string[]) => void;
  readonly onCancel: () => void;
}

/**
 * The choice step for AI proposals, one compact row each: a native checkbox (keyboard and screen reader for free), what it
 * is, today's value beside the proposed one. Everything starts selected except what has a warning, so agreeing takes one tap; «Accept all» and «Reject
 * all» sit on top with the count; Apply needs at least one selected and gives back exactly the selected ones.
 */
export function FillReview({ items, summary = null, labels, onConfirm, onCancel }: FillReviewProps) {
  const titleId = useId();
  // A proposal with a warning is read before it is taken: it starts unselected.
  const [rejected, setRejected] = useState<ReadonlySet<string>>(() => new Set(items.filter((item) => item.warning !== null).map((item) => item.id)));
  const selected = items.filter((item) => !rejected.has(item.id));
  const toggle = (id: string): void =>
    setRejected((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  if (items.length === 0) {
    return (
      <EmptyState title={labels.emptyTitle}>{labels.emptyBody}</EmptyState>
    );
  }

  return (
    <section className={styles["review"]} aria-labelledby={titleId}>
      <div className={styles["head"]}>
        <h2 id={titleId} className={styles["title"]}>
          {labels.title}
        </h2>
        <p className={styles["counter"]} role="status">
          {labels.counter(selected.length, items.length)}
        </p>
      </div>
      {summary !== null && <p className={styles["summary"]}>{summary}</p>}
      <div className={styles["tools"]}>
        <Button variant="text" disabled={rejected.size === 0} onClick={() => setRejected(new Set())}>
          {labels.acceptAll}
        </Button>
        <Button variant="text" disabled={selected.length === 0} onClick={() => setRejected(new Set(items.map((item) => item.id)))}>
          {labels.rejectAll}
        </Button>
      </div>
      <ul className={styles["list"]}>
        {items.map((item) => {
          const isSelected = !rejected.has(item.id);
          return (
            <li key={item.id} className={styles["item"]}>
              <label className={styles["row"]} data-selected={isSelected}>
                <input className={styles["box"]} type="checkbox" checked={isSelected} onChange={() => toggle(item.id)} />
                <span className={styles["mark"]} aria-hidden="true">
                  ✓
                </span>
                <span className={styles["body"]}>
                  <span className={styles["line"]}>
                    <span className={styles["field"]}>{item.field}</span>
                    {item.kindLabel !== null && (
                      <span className={styles["kind"]} data-kind={item.kind}>
                        {item.kindLabel}
                      </span>
                    )}
                  </span>
                  <span className={styles["values"]}>
                    <span className={styles["current"]}>{item.current ?? labels.empty}</span>
                    <span className={styles["arrow"]} aria-hidden="true">
                      →
                    </span>
                    <span className={styles["proposed"]}>{item.proposed}</span>
                  </span>
                  <span className={styles["meta"]}>
                    <ProvenanceBadge provenance={item.provenance} label={item.provenanceLabel} />
                    {item.confidence !== null && <span>{item.confidence}</span>}
                  </span>
                  {item.warning !== null && (
                    <span className={styles["warning"]} role="note">
                      {item.warning}
                    </span>
                  )}
                  {item.reason !== null && <span className={styles["reason"]}>{item.reason}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
      <ActionBar
        sticky
        primary={
          <Button disabled={selected.length === 0} onClick={() => onConfirm(selected.map((item) => item.id))}>
            {labels.apply}
          </Button>
        }
        tertiary={
          <Button variant="text" onClick={onCancel}>
            {labels.discard}
          </Button>
        }
      />
    </section>
  );
}
