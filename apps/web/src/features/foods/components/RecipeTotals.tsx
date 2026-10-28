import { NUTRIENT_KEYS, type Food, type NutrientKey, type NutrientTotal } from "@sinew/domain";
import { Disclosure } from "../../../components/Disclosure";
import { useCatalog } from "../../../i18n/catalog";
import styles from "../Foods.module.css";
import { formatAmount, formatMoney } from "../lib/numbers";
import { MAIN_NUTRIENTS, type RecipeSummary } from "../lib/recipe-totals";
import { FOODS_MESSAGES } from "../messages";

const unitOf = (key: NutrientKey): string => (key === "kcal" ? "kcal" : "g");

/** A total with what stands behind it: nothing known is «not available», a part known is a lower bound with its coverage. */
function useShown(locale: string) {
  const t = useCatalog(FOODS_MESSAGES);
  return (total: NutrientTotal, key: NutrientKey, incomplete: ReadonlySet<NutrientKey>): { readonly value: string; readonly note: string | null } => {
    if (total.coverage <= 0) return { value: t("totals.unavailable"), note: t("totals.noData") };
    // The domain measures coverage by energy, so an ingredient with no energy value is invisible in the energy total: the foods say it.
    const partial = total.coverage < 1 || incomplete.has(key);
    const value = `${partial ? "≥ " : ""}${formatAmount(total.total, locale, key === "kcal" ? 0 : 1)} ${unitOf(key)}`;
    const note = total.coverage < 1 ? t("totals.coverage").replace("{pct}", String(Math.floor(total.coverage * 100))) : partial ? t("totals.incomplete") : null;
    return { value, note };
  };
}

/** Per portion first; the whole recipe, the missing data and the cost underneath. Every number appears once. */
export function RecipeTotals({ summary, servings, foods, locale }: { readonly summary: RecipeSummary; readonly servings: number; readonly foods: ReadonlyMap<string, Food>; readonly locale: string }) {
  const t = useCatalog(FOODS_MESSAGES);
  const shown = useShown(locale);

  if (summary.kind === "empty") return <p className={styles["lead"]}>{t("totals.empty")}</p>;
  if (summary.kind === "blocked") {
    const names = summary.foodIds.map((id) => foods.get(id)?.name ?? t("recipe.foodGone"));
    return (
      <p className={`${styles["notice"]} ${styles["warning"]}`} role="status">
        <span className={styles["noticeText"]}>{t("totals.blocked").replace("{list}", [...new Set(names)].join(", "))}</span>
      </p>
    );
  }

  const { nutrients, missing, incomplete, cost } = summary;
  return (
    <div className={styles["stack"]}>
      <h3 className={styles["sectionTitle"]}>{t("totals.perServing")}</h3>
      <dl className={styles["totals"]}>
        {MAIN_NUTRIENTS.map((key) => {
          const item = shown(nutrients.perServing[key], key, incomplete);
          return (
            <div key={key} className={styles["total"]}>
              <dt>{t(`short.${key}`)}</dt>
              <dd>
                {item.value}
                {item.note !== null && <small>{item.note}</small>}
              </dd>
            </div>
          );
        })}
      </dl>
      {missing.length > 0 && (
        <p className={`${styles["notice"]} ${styles["warning"]}`} role="status">
          <span className={styles["noticeText"]}>{t("totals.missing").replace("{list}", missing.map((m) => `${m.name} (${m.keys.map((k) => t(`short.${k}`)).join(", ")})`).join("; "))}</span>
        </p>
      )}
      <p className={styles["lead"]}>{cost === null ? t("cost.unavailable") : <CostLine cost={cost} servings={servings} foods={foods} locale={locale} />}</p>
      <Disclosure title={t("totals.whole")}>
        <dl className={styles["facts"]}>
          {NUTRIENT_KEYS.map((key) => {
            const item = shown(nutrients.total[key], key, incomplete);
            return (
              <div key={key} className={styles["pair"]}>
                <dt>{t(`short.${key}`)}</dt>
                <dd>{item.note === null ? item.value : `${item.value} (${item.note})`}</dd>
              </div>
            );
          })}
        </dl>
      </Disclosure>
    </div>
  );
}

function CostLine({ cost, servings, foods, locale }: { readonly cost: NonNullable<Extract<RecipeSummary, { kind: "ready" }>["cost"]>; readonly servings: number; readonly foods: ReadonlyMap<string, Food>; readonly locale: string }) {
  const t = useCatalog(FOODS_MESSAGES);
  if (cost.cost === null) return <>{t("cost.none")}</>;
  const total = formatMoney(cost.cost.money.minor, cost.cost.money.currency, locale);
  const each = cost.perServing === null || servings < 1 ? "" : ` · ${t("cost.perServing").replace("{amount}", formatMoney(cost.perServing.money.minor, cost.perServing.money.currency, locale))}`;
  const lacking = cost.missingPrice.map((id) => foods.get(id)?.name ?? t("recipe.foodGone"));
  return (
    <>
      {cost.partial ? t("cost.partial").replace("{amount}", total) : t("cost.total").replace("{amount}", total)}
      {each}
      {cost.cost.estimated && ` · ${t("cost.estimated")}`}
      {cost.partial && ` · ${t("cost.missing").replace("{list}", lacking.join(", "))}`}
    </>
  );
}
