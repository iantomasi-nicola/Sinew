import { mayCountFibreAsCarbs, mayCountFibreInOffCarbs, type CarbsOfRecord, type Food, type OffProduct } from "@sinew/domain";
import type { OffError } from "@sinew/data";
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
import { FOODS_MESSAGES } from "../messages";
import { useOffClient } from "../off/OffClientContext";
import { ERROR_KEY } from "../off/OffSearchPage";
import { formatAmount, localIsoDate, pluralOf } from "../lib/numbers";
import { readFoods } from "../lib/records";
import { REFERENCE_MESSAGES } from "./messages";
import { useReferenceClient } from "./ReferenceClientContext";
import { applyReread, compareWithOff, compareWithRecords, type Reread } from "./reread";
import { REREAD_MESSAGES } from "./reread-messages";
import { KeyFixLink } from "../../ai/KeyFixLink";
import { USDA_KEY_PATH } from "../../ai/keys-paths";
import { referenceErrorDetail, referenceErrorKey, type ReferenceError } from "./usda";

/**
 * `/foods/usda`: the foods saved from USDA or Open Food Facts when the fibre was still counted in the carbohydrates (SNW-2904, SNW-6204). Their records
 * are read again when the page opens (reading only), the page shows before and after, and only the foods the person leaves selected are written.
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
  return (
    <CollectionGate state={state}>
      {(records) => {
        const loaded = readFoods(records);
        return <RereadBody runtime={runtime} foods={loaded.items.filter((food) => mayCountFibreAsCarbs(food) || mayCountFibreInOffCarbs(food, loaded.touched.get(food.id) ?? Number.POSITIVE_INFINITY))} />;
      }}
    </CollectionGate>
  );
}

type Reading =
  | { readonly status: "loading" }
  | { readonly status: "failed"; readonly error: { readonly from: "usda"; readonly error: ReferenceError } | { readonly from: "off"; readonly error: OffError } }
  | { readonly status: "ready"; readonly asked: readonly string[]; readonly records: ReadonlyMap<string, CarbsOfRecord>; readonly products: ReadonlyMap<string, OffProduct> };

const isOff = (food: Food): boolean => food.reference === null;

/** Products asked for in one pass: the service takes one at a time, so a long list is read in turns (after an update the next ones are read). */
export const MAX_OFF_PER_PASS = 25;

function RereadBody({ runtime, foods: all }: { readonly runtime: AppRuntime; readonly foods: readonly Food[] }) {
  const t = useCatalog(REREAD_MESSAGES);
  const foodsT = useCatalog(FOODS_MESSAGES);
  const reference = useCatalog(REFERENCE_MESSAGES);
  const client = useReferenceClient(runtime);
  const off = useOffClient();
  const { locale } = useLocale();
  const [reading, setReading] = useState<Reading>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState(0);
  // Open Food Facts is asked one product at a time: only the first products of this pass are read, the others wait for the next one.
  const allCodes = [...new Set(all.filter(isOff).map((food) => food.barcode ?? ""))].sort();
  const codes = allCodes.slice(0, MAX_OFF_PER_PASS);
  const waiting = all.filter((food) => isOff(food) && !codes.includes(food.barcode ?? "")).length;
  const foods = all.filter((food) => !isOff(food) || codes.includes(food.barcode ?? ""));
  const usdaIds = [...new Set(foods.filter((food) => !isOff(food)).map((food) => food.reference?.id ?? ""))].sort();
  const wantedKey = [...usdaIds.map((id) => `u:${id}`), ...codes.map((code) => `o:${code}`)].join(",");

  useEffect(() => {
    const wanted = wantedKey === "" ? [] : wantedKey.split(",");
    // Writing makes the list shorter: what has been read already is not asked for again.
    if (wanted.length === 0 || wanted.every((key) => reading.status === "ready" && reading.asked.includes(key))) return;
    const stop = new AbortController();
    setReading({ status: "loading" });
    setProgress(0);
    void (async () => {
      const records = usdaIds.length === 0 ? null : await client.carbs(usdaIds, stop.signal);
      if (stop.signal.aborted) return;
      if (records !== null && !records.ok) return setReading({ status: "failed", error: { from: "usda", error: records.error } });
      // One request for each product, one after the other: the service asks for no more than a few a second.
      const products = new Map<string, OffProduct>();
      for (const code of codes) {
        const answer = await off.product(code, locale);
        if (stop.signal.aborted) return;
        if (answer.ok) products.set(code, answer.value.data);
        else if (answer.error.kind !== "not-found") return setReading({ status: "failed", error: { from: "off", error: answer.error } });
        setProgress((n) => n + 1);
      }
      setReading({ status: "ready", asked: wanted, records: records?.value ?? new Map(), products });
    })();
    return () => stop.abort();
  }, [client, off, locale, wantedKey, attempt]);

  if (all.length === 0) {
    return (
      <EmptyState title={t("emptyTitle")} action={<Link to="/foods" className={buttonClassName("tonal")}>{t("back")}</Link>}>
        {t("emptyBody")}
      </EmptyState>
    );
  }
  if (reading.status === "failed") {
    const failure = reading.error;
    const detail = failure.from === "usda" ? referenceErrorDetail(failure.error) : null;
    return (
      <ErrorState
        title={t("failed")}
        action={
          <>
            <Button onClick={() => setAttempt((n) => n + 1)}>{t("retry")}</Button>
            {failure.from === "usda" && failure.error.kind === "auth" && <KeyFixLink to={USDA_KEY_PATH} />}
          </>
        }
      >
        {failure.from === "usda" ? reference(referenceErrorKey(failure.error)) : foodsT(ERROR_KEY[failure.error.kind])}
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
          {codes.length > 0 && <p className={styles["lead"]}>{t("progress").replace("{done}", String(progress)).replace("{total}", String(codes.length))}</p>}
        </div>
      ) : (
        <>
          {waiting > 0 && <p className={styles["lead"]}>{t(`waiting.${pluralOf(waiting, locale)}`).replace("{n}", String(waiting))}</p>}
          <Proposal runtime={runtime} rereads={[...compareWithRecords(foods.filter((food) => !isOff(food)), reading.records), ...compareWithOff(foods.filter(isOff), reading.products)]} />
        </>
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
  const kept: { readonly id: string; readonly name: string; readonly why: "net" | "edited" | "no-fibre" | "gone" | "goneOff" }[] = [];
  for (const { food, outcome } of rereads) {
    if (outcome.kind === "change") {
      items.push({ id: food.id, field: food.name, kind: "correct", kindLabel: null, current: grams(outcome.before), proposed: grams(outcome.after), confidence: t("fibre").replace("{fibre}", grams(outcome.before - outcome.after)), reason: null, provenance: "derived", provenanceLabel: t(isOff(food) ? "sourceOff" : "source"), warning: null });
    } else kept.push({ id: food.id, name: food.name, why: outcome.kind === "gone" ? (isOff(food) ? "goneOff" : "gone") : outcome.why });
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
        kept.some((food) => food.why !== "gone" && food.why !== "goneOff") && <ActionBar primary={<Button onClick={() => void confirm([])}>{t("mark")}</Button>} />
      )}
    </>
  );
}
