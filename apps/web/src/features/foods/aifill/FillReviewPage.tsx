import { Card, EmptyState, ErrorState, List, ListItem, PageHeader, Section, Snackbar } from "@sinew/ui";
import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import capture from "../capture/Capture.module.css";
import { NEW_FOOD_PATH } from "../capture/nav";
import { FOODS_MESSAGES } from "../messages";
import { fieldName, valueText, type Words } from "./format";
import { FillReview, type FillItem, type FillReviewLabels } from "./FillReview";
import { FILL_MESSAGES } from "./messages";
import { FillReviewStateSchema, type FillReviewState } from "./nav";
import { applyAccepted, buildFillReview, type FillReview as FillReviewModel, type FillRow } from "./review";

/**
 * `/foods/ai-fill/review`: what the AI proposed, one row each, every one selected. The person keeps the ones they want;
 * Apply writes exactly those on the form as it is now and opens the editor again (nothing is saved yet). What the person
 * confirmed by hand is not offered, only mentioned.
 */
export function FillReviewPage() {
  const t = useCatalog(FILL_MESSAGES);
  const state = useLocation().state as unknown;
  const parsed = useMemo(() => FillReviewStateSchema.safeParse(state), [state]);
  const from = parsed.success ? parsed.data.entry.from : NEW_FOOD_PATH;
  return (
    <>
      <PageHeader back={<BackLink to={from}>{t("review.back")}</BackLink>} title={t("review.title")} {...(parsed.success ? { subtitle: t("review.lead") } : {})} />
      {parsed.success ? (
        <Loaded state={parsed.data} />
      ) : (
        <EmptyState title={t("review.lostTitle")}>{t("review.lostBody")}</EmptyState>
      )}
    </>
  );
}

function Loaded({ state }: { readonly state: FillReviewState }) {
  const t = useCatalog(FILL_MESSAGES);
  const built = useMemo(() => buildFillReview(state), [state]);
  if (!built.ok) return <ErrorState title={t("review.unreadableTitle")}>{t("review.unreadableBody")}</ErrorState>;
  return <Proposals state={state} review={built.value} />;
}

function Proposals({ state, review }: { readonly state: FillReviewState; readonly review: FillReviewModel }) {
  const t = useCatalog(FILL_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const [problem, setProblem] = useState<string | null>(null);
  const words: Words = { food: tf, fill: t };

  // What every food proposal has in common is said once; a row keeps its own confidence or reason only when it differs.
  // A correction always keeps its own reason: it is the point of the row.
  const fills = review.rows.filter((row) => row.field !== "price" && row.kind === "fill");
  const shared = <T,>(pick: (row: FillRow) => T | null): T | null => {
    const first = fills.length < 2 || fills[0] === undefined ? null : pick(fills[0]);
    return first !== null && fills.every((row) => pick(row) === first) ? first : null;
  };
  const sharedConfidence = shared((row) => row.confidence);
  const sharedReason = shared((row) => row.reason);
  const summary = [sharedConfidence === null ? null : t(`review.confidence.${sharedConfidence}`), sharedReason].filter((x) => x !== null).join(" · ");

  const show = (row: FillRow, value: unknown): string => valueText(row.field, value, locale, words);
  const item = (row: FillRow): FillItem => {
    const values = review.values.get(row.id);
    return {
      id: row.id,
      field: fieldName(row.field, words),
      kind: row.kind,
      kindLabel: t(`review.kind.${row.kind}`),
      current: values?.current == null ? null : show(row, values.current),
      proposed: show(row, values?.proposed),
      confidence: row.confidence === null || (row.kind === "fill" && row.confidence === sharedConfidence) ? null : t(`review.confidence.${row.confidence}`),
      reason: row.reason === null || (row.kind === "fill" && row.reason === sharedReason) ? null : row.reason,
    };
  };

  const labels: FillReviewLabels = {
    title: t("review.listTitle"),
    counter: (selected, total) => t("review.counter").replace("{n}", String(selected)).replace("{total}", String(total)),
    acceptAll: t("review.acceptAll"),
    rejectAll: t("review.rejectAll"),
    apply: t("review.apply"),
    discard: t("review.discard"),
    back: t("review.back"),
    empty: t("review.empty"),
    provenance: t("review.prov"),
    emptyTitle: t("review.emptyTitle"),
    emptyBody: t("review.emptyBody"),
  };

  function apply(selected: readonly string[]): void {
    const result = applyAccepted(review, selected, state.entry.form);
    if (!result.ok) {
      setProblem(t("review.impossible"));
      return;
    }
    void navigate(state.entry.from, { replace: true, state: { applied: { form: result.value.form, via: "ai", changed: result.value.changed, conflicts: result.value.conflicts } } });
  }

  const keptList = review.kept.map((field) => fieldName(field, words)).join(", ");
  const lines = [...(review.kept.length > 0 ? [t("review.kept").replace("{list}", keptList)] : []), ...review.notes.map((note) => t(`review.note.${note}`))];

  return (
    <>
      <FillReview items={review.rows.map(item)} summary={summary === "" ? null : summary} labels={labels} onConfirm={apply} onCancel={() => void navigate(state.entry.from, { replace: true })} />
      {lines.length > 0 && (
        <Card level="container">
          <ul className={capture["plainList"]}>
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Card>
      )}
      {review.doubts.length > 0 && (
        <Section title={t("review.doubtsTitle")} description={t("review.doubtsBody")}>
          <List label={t("review.doubtsTitle")}>
            {review.doubts.map((row) => {
              const values = review.values.get(row.id);
              return (
                <ListItem
                  key={row.id}
                  title={t("review.doubt")
                    .replace("{field}", fieldName(row.field, words))
                    .replace("{current}", values?.current == null ? t("review.empty") : show(row, values.current))
                    .replace("{proposed}", show(row, values?.proposed))}
                />
              );
            })}
          </List>
        </Section>
      )}
      <p className={capture["note"]}>{t("review.model").replace("{model}", review.model)}</p>
      {problem !== null && <Snackbar error>{problem}</Snackbar>}
    </>
  );
}
