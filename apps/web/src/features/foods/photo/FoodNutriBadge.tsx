import { nutriScoreIsStale, type Food } from "@sinew/domain";
import { NutriScoreBadge } from "@sinew/ui";
import { useCatalog } from "../../../i18n/catalog";
import { PHOTO_MESSAGES } from "./messages";
import styles from "./Photo.module.css";

/**
 * The Nutri-Score letter of a food, or nothing when nobody knows it (unknown is not «C»). A letter read from values that
 * were edited afterwards carries a mark and says so in its spoken name.
 */
export function FoodNutriBadge({ food, size = "s", titled = false }: { readonly food: Pick<Food, "basis" | "per100" | "nutriScore">; readonly size?: "s" | "m"; readonly titled?: boolean }) {
  const t = useCatalog(PHOTO_MESSAGES);
  if (food.nutriScore === null) return null;
  const dated = nutriScoreIsStale(food);
  const grade = food.nutriScore.grade;
  const badge = <NutriScoreBadge grade={grade} dated={dated} size={size} label={t(dated ? "nutri.dated" : "nutri.label").replace("{grade}", grade.toUpperCase())} />;
  return titled ? (
    <span className={styles["letterRow"]}>
      <span>{t("nutri.title")}</span>
      {badge}
    </span>
  ) : (
    badge
  );
}
