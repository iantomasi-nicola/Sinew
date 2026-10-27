import type { Provenance } from "@sinew/domain";
import { useId, useState } from "react";
import { cx } from "../cx";
import { Button } from "./Button";
import { ProvenanceBadge } from "./ProvenanceBadge";
import styles from "./ProposalReview.module.css";
import { Skeleton } from "./Skeleton";
import { EmptyState, ErrorState } from "./StateMessage";
import { VisuallyHidden } from "./VisuallyHidden";

/** One change the AI suggests, already formatted for reading. */
export interface Proposal {
  readonly id: string;
  /** What changes, for example "Protein target". */
  readonly field: string;
  /** The value today; `null` when the field is empty (shown with `labels.noCurrent`). */
  readonly current: string | null;
  readonly proposed: string;
  readonly provenance: Provenance;
}

export interface ProposalReviewLabels {
  readonly title: string;
  readonly current: string;
  readonly proposed: string;
  readonly noCurrent: string;
  readonly accept: string;
  readonly reject: string;
  readonly confirm: string;
  readonly cancel: string;
  readonly loading: string;
  readonly emptyTitle: string;
  readonly emptyBody?: string;
  readonly errorTitle: string;
  readonly errorBody?: string;
  readonly retry: string;
  /** Live summary under the list, for example "2 of 3 accepted". */
  readonly summary: (accepted: number, total: number) => string;
  /** The localised word for each provenance kind. */
  readonly provenance: Readonly<Record<Provenance, string>>;
}

export interface ProposalReviewProps {
  readonly proposals: readonly Proposal[];
  readonly labels: ProposalReviewLabels;
  readonly status?: "ready" | "loading" | "error";
  /** The confirmation is being applied: it stays visible but cannot be repeated. */
  readonly busy?: boolean;
  /** Receives only the accepted proposals, in their original order. Writes nothing itself. */
  readonly onConfirm: (accepted: readonly Proposal[]) => void;
  readonly onCancel: () => void;
  readonly onRetry?: () => void;
}

/**
 * The confirmation step for AI proposals. Every proposal starts accepted so that agreeing takes one tap;
 * the reader rejects the ones they do not want, and only the accepted ones leave through `onConfirm`.
 */
export function ProposalReview({ proposals, labels, status = "ready", busy = false, onConfirm, onCancel, onRetry }: ProposalReviewProps) {
  const id = useId();
  const [rejected, setRejected] = useState<ReadonlySet<string>>(new Set());
  const accepted = proposals.filter((p) => !rejected.has(p.id));
  const decide = (proposalId: string, accept: boolean) =>
    setRejected((prev) => {
      const next = new Set(prev);
      if (accept) next.delete(proposalId);
      else next.add(proposalId);
      return next;
    });

  return (
    <section className={styles["review"]} aria-labelledby={`${id}-title`} aria-busy={status === "loading" || undefined}>
      <h2 id={`${id}-title`} className={styles["title"]}>
        {labels.title}
      </h2>
      {status === "loading" && (
        <div role="status" className={styles["loading"]}>
          <VisuallyHidden>{labels.loading}</VisuallyHidden>
          <Skeleton height="5rem" />
          <Skeleton height="5rem" />
        </div>
      )}
      {status === "error" && (
        <ErrorState
          title={labels.errorTitle}
          action={
            onRetry !== undefined && (
              <Button variant="tonal" onClick={onRetry}>
                {labels.retry}
              </Button>
            )
          }
        >
          {labels.errorBody}
        </ErrorState>
      )}
      {status === "ready" && proposals.length === 0 && <EmptyState title={labels.emptyTitle}>{labels.emptyBody}</EmptyState>}
      {status === "ready" && proposals.length > 0 && (
        <ul className={styles["list"]}>
          {proposals.map((p) => {
            const isAccepted = !rejected.has(p.id);
            const groupId = `${id}-${p.id}`;
            return (
              <li key={p.id} className={cx(styles["item"], !isAccepted && styles["rejected"])}>
                <p id={`${groupId}-field`} className={styles["field"]}>
                  {p.field}
                </p>
                <div className={styles["values"]}>
                  <div className={styles["value"]}>
                    <span className={styles["caption"]}>{labels.current}</span>
                    <span className={styles["text"]}>{p.current ?? labels.noCurrent}</span>
                  </div>
                  <span className={styles["arrow"]} aria-hidden="true">
                    →
                  </span>
                  <div className={styles["value"]}>
                    <span className={styles["caption"]}>{labels.proposed}</span>
                    <span className={cx(styles["text"], styles["proposed"])}>{p.proposed}</span>
                    <ProvenanceBadge provenance={p.provenance} label={labels.provenance[p.provenance]} />
                  </div>
                </div>
                <div className={styles["choice"]} role="radiogroup" aria-labelledby={`${groupId}-field`}>
                  <label className={styles["option"]}>
                    <input className={styles["radio"]} type="radio" name={groupId} checked={isAccepted} onChange={() => decide(p.id, true)} />
                    <span aria-hidden="true">✓</span>
                    {labels.accept}
                  </label>
                  <label className={styles["option"]}>
                    <input className={styles["radio"]} type="radio" name={groupId} checked={!isAccepted} onChange={() => decide(p.id, false)} />
                    <span aria-hidden="true">✕</span>
                    {labels.reject}
                  </label>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <div className={styles["footer"]}>
        {status === "ready" && proposals.length > 0 && (
          <p className={styles["summary"]} role="status">
            {labels.summary(accepted.length, proposals.length)}
          </p>
        )}
        <div className={styles["actions"]}>
          <Button variant="text" onClick={onCancel}>
            {labels.cancel}
          </Button>
          {status === "ready" && proposals.length > 0 && (
            <Button busy={busy} disabled={accepted.length === 0} onClick={() => onConfirm(accepted)}>
              {labels.confirm}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
