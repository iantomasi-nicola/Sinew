import { acceptPhotoProposals, type Aisle, type PhotoField, type PhotoFoodProposal, type PhotoWarning, type Provenance } from "@sinew/domain";
import { Card, Disclosure, EmptyState, ErrorState, List, ListItem, PageHeader, ProposalReview, Section, Snackbar, type Proposal, type ProposalReviewLabels } from "@sinew/ui";
import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { formatAmount } from "../lib/numbers";
import { FOODS_MESSAGES, type FoodsKey } from "../messages";
import styles from "./Capture.module.css";
import { applyPhotoResult } from "./draft";
import { CAPTURE_MESSAGES, warningKey } from "./messages";
import { NEW_FOOD_PATH, ReviewStateSchema, type ReviewState } from "./nav";
import { buildReview, type Review } from "./review";
import { numberFormat } from "../../../i18n/intl";

/**
 * `/foods/photo/review`: what the photos gave, as proposals. Every one is selected, each with its mark («read from the
 * photo · to verify», «estimated», «scanned»), and what the person already confirmed by hand is not offered at all. Only
 * the chosen ones are applied, on the food as it is now, and the editor opens again with the fields filled.
 */
export function ReviewPage() {
  const t = useCatalog(CAPTURE_MESSAGES);
  const state = useLocation().state as unknown;
  const parsed = useMemo(() => ReviewStateSchema.safeParse(state), [state]);
  const from = parsed.success ? parsed.data.entry.from : NEW_FOOD_PATH;
  return (
    <>
      <PageHeader back={<BackLink to={from}>{t("review.back")}</BackLink>} title={t("review.title")} {...(parsed.success ? { subtitle: t("review.lead") } : {})} />
      <div className={styles["column"]}>
        {parsed.success ? <Loaded state={parsed.data} /> : <EmptyState title={t("review.lostTitle")}>{t("review.lostBody")}</EmptyState>}
      </div>
    </>
  );
}

const PROVENANCE_OF: Readonly<Record<PhotoFoodProposal["source"], Provenance>> = { scanner: "measured", label: "derived", "ai-estimate": "estimated" };

function Loaded({ state }: { readonly state: ReviewState }) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const built = useMemo(() => buildReview(state), [state]);
  if (!built.ok) {
    return (
      <ErrorState title={t("review.labels.errorTitle")}>
        {built.error === "impossible" ? t("review.impossible") : t("review.labels.errorTitle")}
      </ErrorState>
    );
  }
  return <Proposals state={state} review={built.value} />;
}

/** The label of a field, from the texts of the food form. */
function fieldKey(field: PhotoField | PhotoFoodProposal["field"]): FoodsKey {
  switch (field) {
    case "name":
      return "form.name";
    case "brand":
      return "form.brand";
    case "barcode":
      return "form.barcode";
    case "basis":
      return "form.basis";
    case "packSize":
      return "form.pack";
    case "pieceSize":
      return "form.piece";
    case "aisle":
      return "form.aisle";
    default:
      return `nutrient.${field}`;
  }
}

function Proposals({ state, review }: { readonly state: ReviewState; readonly review: Review }) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const [problem, setProblem] = useState<string | null>(null);
  const { outcome, summary, draft } = review;

  const show = (field: PhotoFoodProposal["field"], value: PhotoFoodProposal["proposed"] | null): string | null => {
    if (value === null) return null;
    if (typeof value === "number") return formatAmount(value, locale, 2);
    if (typeof value === "string") return field === "aisle" ? tf(`aisle.${value as Aisle}`) : value;
    return `${formatAmount(value.amount, locale, 2)} ${tf(`unit.${value.unit}`)}`;
  };

  const offered = outcome.proposals.filter((p) => p.preselected);
  const doubts = outcome.proposals.filter((p) => !p.preselected);
  const items: Proposal[] = offered.map((p) => ({
    id: p.id,
    field: `${tf(fieldKey(p.field))} · ${t(`review.kind.${p.kind}`)}`,
    current: show(p.field, p.current),
    proposed: show(p.field, p.proposed) ?? "",
    provenance: PROVENANCE_OF[p.source],
  }));

  const labels: ProposalReviewLabels = {
    title: t("review.labels.title"),
    current: t("review.labels.current"),
    proposed: t("review.labels.proposed"),
    noCurrent: t("review.labels.noCurrent"),
    accept: t("review.labels.accept"),
    reject: t("review.labels.reject"),
    confirm: t("review.labels.confirm"),
    cancel: t("review.labels.cancel"),
    loading: t("review.labels.loading"),
    emptyTitle: t("review.labels.emptyTitle"),
    emptyBody: t("review.labels.emptyBody"),
    errorTitle: t("review.labels.errorTitle"),
    retry: t("review.labels.retry"),
    summary: (accepted, total) => t("review.labels.summary").replace("{n}", String(accepted)).replace("{total}", String(total)),
    provenance: { measured: t("review.prov.measured"), derived: t("review.prov.derived"), estimated: t("review.prov.estimated") },
  };

  function apply(accepted: readonly Proposal[]): void {
    const result = acceptPhotoProposals(outcome, accepted.map((p) => p.id), draft);
    if (!result.ok) {
      setProblem(t("review.impossible"));
      return;
    }
    const form = applyPhotoResult(state.entry.form, result.value);
    void navigate(state.entry.from, { replace: true, state: { applied: { form, via: "photo", changed: result.value.changes.length, conflicts: result.value.conflicts.length } } });
  }

  const list = (fields: readonly PhotoField[]): string => fields.map((f) => tf(fieldKey(f))).join(", ");
  const other = state.entry.form.basis === "g" ? "ml" : "g";

  return (
    <>
      {outcome.barcode?.from === "scanner" && (
        <Card level="container">
          <p className={styles["note"]}>{t("review.scanned")}</p>
        </Card>
      )}
      {outcome.warnings.length > 0 && (
        <Card level="container">
          <ul className={styles["plainList"]}>
            {outcome.warnings.map((w: PhotoWarning) => (
              <li key={`${w.code}:${w.field ?? ""}`}>{t(warningKey(w.code)).replace("{other}", other)}</li>
            ))}
          </ul>
        </Card>
      )}
      {state.ms !== undefined && (
        <p className={styles["note"]}>
          {t("review.answered").replace("{model}", review.model).replace("{s}", numberFormat(locale, { maximumFractionDigits: 1 }).format(state.ms / 1000))}
        </p>
      )}
      <ProposalReview proposals={items} labels={labels} onConfirm={apply} onCancel={() => void navigate(state.entry.from, { replace: true })} />
      {doubts.length > 0 && (
        <Section title={t("review.doubtsTitle")} description={t("review.doubtsBody")}>
          <List label={t("review.doubtsTitle")}>
            {doubts.map((p) => (
              <ListItem
                key={p.id}
                title={t("review.doubt")
                  .replace("{field}", tf(fieldKey(p.field)))
                  .replace("{current}", show(p.field, p.current) ?? "")
                  .replace("{proposed}", show(p.field, p.proposed) ?? "")}
              />
            ))}
          </List>
        </Section>
      )}
      <Disclosure title={t("review.seenTitle")}>
        <ul className={styles["plainList"]}>
          {summary.read.length > 0 && <li>{t("review.seen.read").replace("{list}", list(summary.read))}</li>}
          {summary.estimated.length > 0 && <li>{t("review.seen.estimated").replace("{list}", list(summary.estimated))}</li>}
          {summary.conflicts.length > 0 && <li>{t("review.seen.conflict").replace("{list}", list(summary.conflicts))}</li>}
          {summary.notSeen.length > 0 && <li>{t("review.seen.notSeen").replace("{list}", list(summary.notSeen))}</li>}
          {summary.fromServing.length > 0 && <li>{t("review.seen.fromServing").replace("{list}", list(summary.fromServing))}</li>}
          {summary.derived.length > 0 && <li>{t("review.seen.derived")}</li>}
          {outcome.basis !== null && <li>{t("review.seen.basis").replace("{to}", tf(`basis.${outcome.basis.to}`))}</li>}
          {summary.confidence !== null && <li>{t("review.seen.confidence").replace("{level}", t(`review.confidence.${summary.confidence}`))}</li>}
          <li>{t("review.model").replace("{model}", review.model)}</li>
        </ul>
      </Disclosure>
      {problem !== null && <Snackbar error>{problem}</Snackbar>}
    </>
  );
}
