import type { Food } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Chip, Field, Section, SegmentedControl, Sheet } from "@sinew/ui";
import { useState } from "react";
import { Link } from "react-router";
import { newFoodHref } from "../foods/lib/back";
import { emptyForm } from "../foods/lib/food-form";
import { useCatalog } from "../../i18n/catalog";
import type { Kitchen } from "../pantry/kitchen";
import { fill } from "../pantry/format";
import { SHOPPING_MESSAGES } from "./messages";
import styles from "./Shopping.module.css";
import { canReplace, isEmpty, type Scope } from "./substitute";

const MAX_HOME = 8;
const MAX_SEARCH = 6;

interface Props {
  readonly food: Food;
  readonly kitchen: Kitchen;
  readonly scope: Scope;
  /** The address of this sheet: where a new food returns to once it is saved. */
  readonly returnTo: string;
  /** A food just created from here: already chosen when it fits. */
  readonly pickId: string | null;
  readonly onClose: () => void;
  /** Writes the replacement; resolves with the reason when it did not work. */
  readonly onApply: (to: Food, withPlan: boolean) => Promise<string | null>;
}

/**
 * «Replace with…» — from what is at home (same aisle first), or by searching any other food; a food that does not exist yet is added
 * with the photo or by hand and then found here. What changes is said before: what was added by hand always moves, the plan only if the person
 * chooses so (the list comes from the plan, so leaving it means the list keeps asking for the old food). One write, one undo.
 */
export function SubstituteSheet({ food, kitchen, scope, returnTo, pickId, onClose, onApply }: Props) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<Food | null>(() => {
    const made = pickId === null ? undefined : kitchen.foods.get(pickId);
    return made !== undefined && canReplace(food, made, scope) ? made : null;
  });
  const [plan, setPlan] = useState<"plan" | "keep">("plan");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const fits = (candidate: Food): boolean => canReplace(food, candidate, scope);
  const home = kitchen.states
    .filter((state) => state.available.amount > 0 && fits(state.food))
    .map((state) => state.food)
    .sort((a, b) => Number(b.aisle === food.aisle) - Number(a.aisle === food.aisle) || a.name.localeCompare(b.name))
    .slice(0, MAX_HOME);
  const text = search.trim().toLocaleLowerCase();
  const found =
    text === ""
      ? []
      : [...kitchen.foods.values()]
          .filter((candidate) => fits(candidate) && `${candidate.name} ${candidate.brand ?? ""}`.toLocaleLowerCase().includes(text))
          .sort((a, b) => a.name.localeCompare(b.name))
          .slice(0, MAX_SEARCH);

  const hand = scope.wishes.length;
  const planned = scope.planItems.length;
  const withPlan = planned > 0 && plan === "plan";
  const blocked = picked !== null && hand === 0 && !withPlan;

  const apply = async (): Promise<void> => {
    if (picked === null) {
      setError(t("sub.pick"));
      return;
    }
    setSaving(true);
    const failed = await onApply(picked, withPlan);
    setSaving(false);
    setError(failed);
    if (failed === null) onClose();
  };

  const choices = (foods: readonly Food[]) => (
    <div className={styles["choices"]}>
      {foods.map((candidate) => (
        <Chip key={candidate.id} selected={picked?.id === candidate.id} onToggle={(selected) => setPicked(selected ? candidate : null)}>
          {candidate.name}
        </Chip>
      ))}
    </div>
  );

  return (
    <Sheet
      title={fill(t("sub.title"), { name: food.name })}
      closeLabel={t("shop.close")}
      onClose={onClose}
      actions={
        <ActionBar
          label={t("sub.title")}
          primary={
            <Button busy={saving} disabled={picked === null || blocked || isEmpty(scope)} onClick={() => void apply()}>
              {picked === null ? t("sub.action") : fill(t("sub.apply"), { name: picked.name })}
            </Button>
          }
        />
      }
    >
      {isEmpty(scope) ? (
        <p className={styles["note"]}>{fill(t("sub.nothing"), { name: food.name })}</p>
      ) : (
        <>
          <Section flush title={t("sub.home")}>
            <div className={styles["stack"]}>{home.length === 0 ? <p className={styles["note"]}>{t("sub.homeNone")}</p> : choices(home)}</div>
          </Section>
          <Section flush title={t("sub.search")}>
            <div className={styles["stack"]}>
              <Field
                label={t("sub.search")}
                type="search"
                value={search}
                onChange={(event) => {
                  setSearch(event.target.value);
                }}
              />
              {text !== "" && found.length === 0 && <p className={styles["note"]}>{t("sub.noMatch")}</p>}
              {found.length > 0 && choices(found)}
            </div>
          </Section>
          <Section flush title={t("sub.new")}>
            <div className={styles["stack"]}>
              <div className={styles["choices"]}>
                <Link className={buttonClassName("tonal")} to="/foods/photo" state={{ entry: { from: newFoodHref(returnTo), id: null, form: emptyForm() } }}>
                  {t("sub.newPhoto")}
                </Link>
                <Link className={buttonClassName("tonal")} to={newFoodHref(returnTo)}>
                  {t("sub.newManual")}
                </Link>
              </div>
              <p className={styles["note"]}>{t("sub.newHint")}</p>
            </div>
          </Section>
          <Section flush title={t("sub.effect")}>
            <div className={styles["stack"]}>
              {hand > 0 && <p className={styles["note"]}>{fill(t("sub.effectHand"), { count: String(hand) })}</p>}
              {planned > 0 && (
                <>
                  <p className={styles["note"]}>{fill(t("sub.effectPlan"), { count: String(planned) })}</p>
                  <SegmentedControl
                    label={t("sub.effect")}
                    value={plan}
                    onChange={setPlan}
                    options={[
                      { value: "plan", label: fill(t("sub.planAlso"), { count: String(planned) }) },
                      { value: "keep", label: t("sub.planKeep") },
                    ]}
                  />
                  {plan === "keep" && <p className={styles["note"]}>{fill(t("sub.planKeepNote"), { name: food.name })}</p>}
                </>
              )}
              {scope.viaRecipes > 0 && <p className={styles["note"]}>{fill(t("sub.recipes"), { count: String(scope.viaRecipes) })}</p>}
              {scope.locked > 0 && <p className={styles["note"]}>{fill(t("sub.locked"), { count: String(scope.locked) })}</p>}
            </div>
          </Section>
        </>
      )}
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
