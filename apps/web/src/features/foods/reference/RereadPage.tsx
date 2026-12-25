import { mayCountFibreAsCarbs, type CarbsOfRecord, type Food } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Disclosure, EmptyState, ErrorState, PageHeader, Skeleton, VisuallyHidden } from "@sinew/ui";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCollection } from "../../../data/useCollection";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { FillReview, type FillItem } from "../aifill/FillReview";
import { CollectionGate } from "../components/controls";
import styles from "../Foods.module.css";
import type { Flash } from "../lib/flash";
import { formatAmount, localIsoDate, pluralOf } from "../lib/numbers";
import { readFoods } from "../lib/records";
import { REFERENCE_MESSAGES } from "./messages";
import { useReferenceClient } from "./ReferenceClientContext";
import { applyReread, compareWithRecords, type Reread } from "./reread";
import { REREAD_MESSAGES } from "./reread-messages";
import { referenceErrorDetail, referenceErrorKey, type ReferenceError } from "./usda";

/**
 * `/foods/usda`: the foods saved from USDA when the fibre was still counted in the carbohydrates (SNW-2904). Their records are read again when the
 * page opens, the page shows before and after, and only the foods the person leaves selected are written.
 */
export function RereadPage() {
  const t = useCatalog(REREAD_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/foods">{t("back")}</BackLink>} title={t("title")} />
      <WithRuntime>{(runtime) => <RereadFoods runtime={runtime} />}</WithRuntime>
    </>
  );
}

function RereadFoods({ runtime }: { readonly runtime: AppRuntime }) {
  const state = useCollection(runtime, "foods");
  return <CollectionGate state={state}>{(records) => <RereadBody runtime={runtime} foods={readFoods(records).items.filter(mayCountFibreAsCarbs)} />}</CollectionGate>;
}

type Reading = { readonly status: "loading" } | { readonly status: "failed"; readonly error: ReferenceError } | { readonly status: "ready"; readonly asked: readonly string[]; readonly records: ReadonlyMap<string, CarbsOfRecord> };

function RereadBody({ runtime, foods }: { readonly runtime: AppRuntime; readonly foods: readonly Food[] }) {
  const t = useCatalog(REREAD_MESSAGES);
  const reference = useCatalog(REFERENCE_MESSAGES);
  const client = useReferenceClient(runtime);
  const [reading, setReading] = useState<Reading>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const ids = [...new Set(foods.map((food) => food.reference?.id ?? ""))].sort().join(",");

  useEffect(() => {
    const wanted = ids === "" ? [] : ids.split(",");
    // Writing makes the list shorter: what has been read already is not asked for again.
    if (wanted.every((id) => reading.status === "ready" && reading.asked.includes(id))) return;
    const stop = new AbortController();
    setReading({ status: "loading" });
    void client.carbs(wanted, stop.signal).then((answer) => {
      if (!stop.signal.aborted) setReading(answer.ok ? { status: "ready", asked: wanted, records: answer.value } : { status: "failed", error: answer.error });
    });
    return () => stop.abort();
  }, [client, ids, attempt]);

  if (foods.length === 0) {
    return (
      <EmptyState title={t("emptyTitle")} action={<Link to="/foods" className={buttonClassName("tonal")}>{t("back")}</Link>}>
        {t("emptyBody")}
      </EmptyState>
    );
  }
  if (reading.status === "failed") {
    const detail = referenceErrorDetail(reading.error);
    return (
      <ErrorState title={t("failed")} action={<Button onClick={() => setAttempt((n) => n + 1)}>{t("retry")}</Button>}>
        {reference(referenceErrorKey(reading.error))}
        {detail !== null && ` (${detail})`}
      </ErrorState>
    );
  }
  return (
    <div className={`${styles["stack"]} ${styles["column"]}`}>
      <p className={styles["lead"]}>{t("why")}</p>
      {reading.status === "loading" ? (
        <div className={styles["stack"]} role="status">
          <Skeleton height="4.5rem" />
          <Skeleton height="4.5rem" />
          <VisuallyHidden>{t("loading")}</VisuallyHidden>
        </div>
      ) : (
        <Proposal runtime={runtime} rereads={compareWithRecords(foods, reading.records)} />
      )}
    </div>
  );
}

function Proposal({ runtime, rereads }: { readonly runtime: AppRuntime; readonly rereads: readonly Reread[] }) {
  const t = useCatalog(REREAD_MESSAGES);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const [failed, setFailed] = useState(false);
  const grams = (value: number): string => `${formatAmount(value, locale, 2)} g`;
  const items: FillItem[] = [];
  const kept: { readonly id: string; readonly name: string; readonly why: "net" | "edited" | "no-fibre" | "gone" }[] = [];
  for (const { food, outcome } of rereads) {
    if (outcome.kind === "change") {
      items.push({ id: food.id, field: food.name, kind: "correct", kindLabel: null, current: grams(outcome.before), proposed: grams(outcome.after), confidence: t("fibre").replace("{fibre}", grams(outcome.before - outcome.after)), reason: null, provenance: "derived", provenanceLabel: t("source"), warning: null });
    } else kept.push({ id: food.id, name: food.name, why: outcome.kind === "gone" ? "gone" : outcome.why });
  }
  items.sort((a, b) => a.field.localeCompare(b.field, locale));

  async function confirm(chosen: readonly string[]): Promise<void> {
    setFailed(false);
    const done = await applyReread(runtime, rereads.filter(({ food, outcome }) => outcome.kind === "same" || chosen.includes(food.id)), localIsoDate(runtime.data.ctx.now()));
    if (done === null) return setFailed(true);
    void navigate("/foods", { state: { kind: "reread", changed: done.changed, undo: [...done.undo] } satisfies Flash });
  }

  return (
    <>
      {items.length > 0 && <p className={styles["lead"]}>{t("effect")}</p>}
      {failed && (
        <p className={`${styles["notice"]} ${styles["problem"]}`} role="alert">
          <span className={styles["noticeText"]}>{t("saveFailed")}</span>
        </p>
      )}
      {kept.length > 0 && (
        <Disclosure title={t(`same.${pluralOf(kept.length, locale)}`).replace("{n}", String(kept.length))} open={items.length === 0}>
          <ul className={styles["plainList"]}>
            {kept.map(({ id, name, why }) => (
              <li key={id}>
                {name}: {t(`same.${why}`)}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
      {items.length > 0 ? (
        <FillReview
          items={items}
          labels={{
            title: t("list"),
            counter: (selected, total) => t("counter").replace("{selected}", String(selected)).replace("{total}", String(total)),
            acceptAll: t("acceptAll"),
            rejectAll: t("rejectAll"),
            apply: t("apply"),
            discard: t("notNow"),
            empty: "",
            emptyTitle: t("emptyTitle"),
            emptyBody: t("emptyBody"),
          }}
          onConfirm={(chosen) => void confirm(chosen)}
          onCancel={() => void navigate("/foods")}
        />
      ) : (
        kept.some((food) => food.why !== "gone") && <ActionBar primary={<Button onClick={() => void confirm([])}>{t("mark")}</Button>} />
      )}
    </>
  );
}
