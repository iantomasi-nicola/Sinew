import { FOOD_MICROS_COLLECTION, foodMicrosToData, putRecord, removeRecord } from "@sinew/data";
import { createFoodMicros, MICRO_KEYS, MICRO_UNITS, type Food, type FoodMicros, type MicroKey, type MicroSource, type MicroValue } from "@sinew/domain";
import { ActionBar, Button, EmptyState, ErrorState, Field, List, ListItem, PageHeader, Section, Skeleton } from "@sinew/ui";
import { useState } from "react";
import { useNavigate, useParams } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { parseDecimal } from "../../checkin/format";
import { REFERENCE_MESSAGES } from "../../foods/reference/messages";
import { useReferenceClient } from "../../foods/reference/ReferenceClientContext";
import { referenceErrorKey, type ReferenceCandidate } from "../../foods/reference/usda";
import { fill, useFormat } from "../../pantry/format";
import { nutritionIdFor } from "../ids";
import { fetchOffMicros } from "../net";
import styles from "../Nutrition.module.css";
import { NoticeBar, useNotice } from "../Notice";
import { MICRO_MESSAGES, nutrientKey } from "./messages";
import { useMicroData } from "./model";

const MINERALS: readonly MicroKey[] = MICRO_KEYS.filter((k) => !k.startsWith("vitamin") && k !== "folate");
const VITAMINS: readonly MicroKey[] = MICRO_KEYS.filter((k) => !MINERALS.includes(k));

/** `/meals/micros/:foodId`: the vitamins and minerals of one food, typed from its label or read from a database. */
export function MicroFood() {
  return <WithRuntime>{(runtime) => <Loader runtime={runtime} />}</WithRuntime>;
}

function Loader({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(MICRO_MESSAGES);
  const format = useFormat();
  const { foodId = "" } = useParams();
  const state = useMicroData(runtime);
  if (state.status === "failed") return <ErrorState retry title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;
  const food = state.data.foods.get(foodId);
  const back = <BackLink to="/meals/micros">{t("micro.edit.back")}</BackLink>;
  if (food === undefined) {
    return (
      <>
        <PageHeader back={back} title={t("micro.title")} />
        <EmptyState title={t("micro.edit.missing")}>{t("micro.edit.missingBody")}</EmptyState>
      </>
    );
  }
  return (
    <>
      <PageHeader back={back} title={food.name} subtitle={fill(t("micro.edit.lead"), { basis: food.basis })} />
      <Editor key={food.id} runtime={runtime} food={food} held={state.data.micros.get(food.id)} />
    </>
  );
}

/** One field: what is written, and the reading it came from while nobody has touched it. */
interface Draft {
  readonly text: string;
  readonly read: MicroValue | null;
}
type Drafts = Readonly<Record<MicroKey, Draft>>;

function Editor({ runtime, food, held }: { readonly runtime: AppRuntime; readonly food: Food; readonly held: FoodMicros | undefined }) {
  const t = useCatalog(MICRO_MESSAGES);
  const ref = useCatalog(REFERENCE_MESSAGES);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const usda = useReferenceClient(runtime);
  const [notice, setNotice] = useNotice();
  const plain = (value: number): string => (locale === "it" ? String(value).replace(".", ",") : String(value));
  const [drafts, setDrafts] = useState<Drafts>(() => Object.fromEntries(MICRO_KEYS.map((key) => {
    const value = held?.per100[key];
    return [key, value === undefined ? { text: "", read: null } : { text: plain(value.value), read: value }];
  })) as Record<MicroKey, Draft>);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<"off" | "usda" | null>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<readonly ReferenceCandidate[] | null>(null);

  const invalid = (draft: Draft): boolean => draft.text.trim() !== "" && ((n) => n === null || n < 0)(parseDecimal(draft.text));

  /** Readings of a source into the fields: what the person typed from the label stays. */
  const take = (values: Readonly<Partial<Record<MicroKey, number>>>, source: MicroSource, density: number | null = null): void => {
    const next = { ...drafts };
    let count = 0;
    for (const key of MICRO_KEYS) {
      const value = values[key];
      const draft = drafts[key];
      if (value === undefined || (draft.text.trim() !== "" && (draft.read === null || draft.read.source === "label"))) continue;
      next[key] = { text: plain(value), read: { value, source } };
      count += 1;
    }
    setDrafts(next);
    setNotice({ text: density === null ? fill(t("micro.edit.filled"), { count: String(count) }) : fill(t("micro.edit.filledDensity"), { count: String(count), density: plain(density) }) });
  };

  /** A food measured in ml: the record's values per 100 g become values per 100 ml with the density of that same record, or nothing at all. */
  const useRecord = async (c: ReferenceCandidate): Promise<void> => {
    if (food.basis === "g") {
      take(c.micros, "reference");
      return setFound(null);
    }
    setBusy("usda");
    const answer = await usda.density(c.id);
    setBusy(null);
    if (!answer.ok) return setNotice({ text: ref(referenceErrorKey(answer.error)), error: true });
    if (answer.value === null) return setNotice({ text: t("micro.edit.noDensity"), error: true });
    const per100ml = Object.fromEntries(Object.entries(c.micros).map(([key, value]) => [key, Math.round(value * (answer.value ?? 0) * 1000) / 1000]));
    take(per100ml, "reference", answer.value);
    setFound(null);
  };

  const readOff = async (barcode: string): Promise<void> => {
    setBusy("off");
    const answer = await fetchOffMicros(barcode, food.id);
    setBusy(null);
    if (!answer.ok) return setNotice({ text: t("micro.edit.offFailed"), error: true });
    if (answer.value === null) return setNotice({ text: t("micro.edit.offNone") });
    take(Object.fromEntries(Object.entries(answer.value.per100).map(([key, v]) => [key, v.value])), "open-food-facts");
  };

  const searchUsda = async (): Promise<void> => {
    if (query.trim() === "") return;
    setBusy("usda");
    const answer = await usda.search(query.trim());
    setBusy(null);
    if (!answer.ok) return setNotice({ text: ref(referenceErrorKey(answer.error)), error: true });
    setFound(answer.value.filter((c) => Object.keys(c.micros).length > 0));
  };

  const save = async (): Promise<void> => {
    setTried(true);
    if (MICRO_KEYS.some((key) => invalid(drafts[key]))) return setNotice({ text: t("micro.edit.fix"), error: true });
    const values: Partial<Record<MicroKey, MicroValue>> = {};
    for (const key of MICRO_KEYS) {
      const { text, read } = drafts[key];
      const value = parseDecimal(text);
      if (value !== null) values[key] = read ?? { value, source: "label" };
    }
    const key = { collection: FOOD_MICROS_COLLECTION, id: nutritionIdFor(`micros:${food.id}`) };
    const made = Object.keys(values).length === 0 ? null : createFoodMicros(food.id, values);
    if (made !== null && !made.ok) return setNotice({ text: t("micro.edit.failed"), error: true });
    const ctx = runtime.data.ctx;
    const written = made === null ? await removeRecord(ctx, key) : await putRecord(ctx, key, foodMicrosToData(made.value));
    if (!written.ok) return setNotice({ text: t("micro.edit.failed"), error: true });
    void navigate("/meals/micros");
  };

  const field = (key: MicroKey) => {
    const draft = drafts[key];
    const source = draft.text.trim() === "" ? null : (draft.read?.source ?? "label");
    return (
      <Field
        key={key}
        label={`${t(nutrientKey(key))} (${MICRO_UNITS[key]})`}
        name={key}
        inputMode="decimal"
        autoComplete="off"
        value={draft.text}
        {...(source === null ? {} : { hint: t(`micro.edit.source.${source}`) })}
        {...(tried && invalid(draft) ? { error: t("micro.edit.invalid") } : {})}
        onChange={(event) => setDrafts({ ...drafts, [key]: { text: event.target.value, read: null } })}
      />
    );
  };

  return (
    <div className={styles["stack"]}>
      <Section title={t("micro.edit.fill")}>
        <div className={styles["stack"]}>
          {food.barcode !== null && (
            <Button variant="tonal" busy={busy === "off"} onClick={() => void readOff(food.barcode ?? "")}>
              {t("micro.edit.off")}
            </Button>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void searchUsda();
            }}
          >
            <Field
              label={`${t("micro.edit.usda")}: ${t("micro.edit.usdaLabel").toLowerCase()}`}
              name="usda"
              autoComplete="off"
              lang="en"
              hint={food.basis === "ml" ? t("micro.edit.usdaVolume") : t("micro.edit.usdaHint")}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              action={
                <Button type="submit" variant="tonal" busy={busy === "usda"}>
                  {t("micro.edit.usdaSearch")}
                </Button>
              }
            />
          </form>
          {found !== null && found.length === 0 && <p className={styles["note"]}>{t("micro.edit.usdaNone")}</p>}
          {found !== null && found.length > 0 && (
            <List label={t("micro.edit.usda")}>
              {found.map((c) => (
                <ListItem
                  key={c.id}
                  title={<span lang="en">{c.name}</span>}
                  description={`${ref(`ref.type.${c.dataType}`)} · ${fill(t("micro.values"), { known: String(Object.keys(c.micros).length), count: String(MICRO_KEYS.length) })}`}
                  action={
                    <Button
                      variant="tonal"
                      aria-label={fill(t("micro.edit.useLabel"), { name: c.name })}
                      busy={busy === "usda"}
                      onClick={() => void useRecord(c)}
                    >
                      {t("micro.edit.use")}
                    </Button>
                  }
                />
              ))}
            </List>
          )}
        </div>
      </Section>
      <form
        className={styles["stack"]}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <Section title={t("micro.edit.minerals")}>
          <div className={styles["pair"]}>{MINERALS.map(field)}</div>
        </Section>
        <Section title={t("micro.edit.vitamins")}>
          <div className={styles["pair"]}>{VITAMINS.map(field)}</div>
        </Section>
        <ActionBar sticky label={food.name} primary={<Button type="submit">{t("micro.edit.save")}</Button>} />
      </form>
      <NoticeBar notice={notice} undoLabel="" />
    </div>
  );
}
