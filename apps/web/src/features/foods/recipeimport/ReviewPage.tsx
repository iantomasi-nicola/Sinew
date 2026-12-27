import { parseAiRecipe } from "@sinew/data";
import { matchIngredients, type Food, type ImportLine, type IngredientChoice, type RecipeImportProposal, type RecipeReading } from "@sinew/domain";
import { ActionBar, Badge, Button, Callout, ConfirmAction, Disclosure, EmptyState, Field, PageHeader, ProvenanceBadge, QuantityField, Section, Switch } from "@sinew/ui";
import { useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCollection } from "../../../data/useCollection";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { CollectionGate, SelectField, TextAreaField } from "../components/controls";
import styles from "../Foods.module.css";
import { FillSheet } from "../aifill/FillSheet";
import { emptyForm, type FoodForm } from "../lib/food-form";
import { parseDecimal } from "../lib/numbers";
import { readFoods, together } from "../lib/records";
import { FOODS_MESSAGES } from "../messages";
import { buildProposal, saveImport, unitsOfLine } from "./flow";
import { RECIPE_IMPORT_MESSAGES, type RecipeImportKey } from "./messages";
import { IMPORT_PATH, ImportReviewStateSchema, type ImportReviewState } from "./nav";
import { numberFormat } from "../../../i18n/intl";

/**
 * `/recipes/import/review`: the recipe the AI read, line by line. Every ingredient shows the food it was matched to (or the
 * candidates, or a new food to complete), its quantity and who gave it (the recipe, the AI's estimate, or the person); each
 * one is included or left out by choice, and nothing is saved before «Create the recipe». Values the recipe does not give stay
 * unknown, never zero; a new food is created with no values, to be completed afterwards.
 */
export function ImportReviewPage() {
  const t = useCatalog(RECIPE_IMPORT_MESSAGES);
  const state = useLocation().state as unknown;
  const parsed = useMemo(() => ImportReviewStateSchema.safeParse(state), [state]);
  return (
    <>
      <PageHeader back={<BackLink to={IMPORT_PATH}>{t("review.back")}</BackLink>} title={t("review.title")} {...(parsed.success ? { subtitle: t("review.lead") } : {})} />
      {parsed.success ? (
        <WithRuntime>{(runtime) => <Loader runtime={runtime} state={parsed.data} />}</WithRuntime>
      ) : (
        <EmptyState title={t("review.lostTitle")}>{t("review.lostBody")}</EmptyState>
      )}
    </>
  );
}

function Loader({ runtime, state }: { readonly runtime: AppRuntime; readonly state: ImportReviewState }) {
  const t = useCatalog(RECIPE_IMPORT_MESSAGES);
  const foodsState = useCollection(runtime, "foods");
  const reading = useMemo(() => parseAiRecipe(state.answer.text), [state.answer.text]);
  return (
    <CollectionGate state={together(foodsState)}>
      {() => {
        const foods = readFoods(foodsState.status === "ready" ? foodsState.records : []).items;
        return reading.ok ? <Review runtime={runtime} state={state} reading={reading.value.answer} foods={foods} /> : <EmptyState title={t("review.unreadableTitle")}>{t("review.unreadableBody")}</EmptyState>;
      }}
    </CollectionGate>
  );
}

const NEW = "new";
const UNRESOLVED = "";

/** The value of the food selector for a line. */
function selectorOf(line: ImportLine): string {
  if (line.use.kind === "food") return `food:${line.use.foodId}`;
  if (line.use.kind === "new-food") return NEW;
  return UNRESOLVED;
}

function Review({ runtime, state, reading, foods }: { readonly runtime: AppRuntime; readonly state: ImportReviewState; readonly reading: RecipeReading; readonly foods: readonly Food[] }) {
  const t = useCatalog(RECIPE_IMPORT_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const recipeId = useMemo(() => runtime.data.ctx.newId(), [runtime]);
  const matches = useMemo(() => matchIngredients(reading, foods), [reading, foods]);
  const foodById = useMemo(() => new Map(foods.map((f) => [f.id, f])), [foods]);
  const [choices, setChoices] = useState<ReadonlyMap<number, IngredientChoice>>(new Map());
  const [name, setName] = useState<string | null>(null);
  const [servings, setServings] = useState<string | null>(null);
  const [method, setMethod] = useState<string | null>(null);
  const [time, setTime] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // New foods completed on this review (food id → the form the AI or a reference record filled); saved with the recipe, not before.
  const [completions, setCompletions] = useState<ReadonlyMap<string, FoodForm>>(new Map());
  const [completing, setCompleting] = useState<{ readonly foodId: string; readonly form: FoodForm } | null>(null);

  const typedServings = servings === null ? null : parseDecimal(servings);
  const servingsValue = typedServings?.kind === "number" && Number.isSafeInteger(typedServings.value) && typedServings.value >= 1 ? typedServings.value : null;
  const proposal: RecipeImportProposal | null = useMemo(
    () => buildProposal({ reading, matches, foods, recipeId, model: state.answer.model, at: state.at, choices, name, servings: servingsValue, method, time }),
    [reading, matches, foods, recipeId, state.answer.model, state.at, choices, name, servingsValue, method, time],
  );

  const setChoice = (index: number, patch: IngredientChoice | null): void =>
    setChoices((current) => {
      const next = new Map(current);
      if (patch === null) next.delete(index);
      else next.set(index, { ...(current.get(index) ?? {}), ...patch });
      return next;
    });

  if (proposal === null) return <EmptyState title={t("review.unreadableTitle")}>{t("review.unreadableBody")}</EmptyState>;

  async function create(): Promise<void> {
    if (busy || proposal === null) return;
    setBusy(true);
    setFailure(null);
    const saved = await saveImport(runtime, proposal, completions);
    if (!saved.ok) {
      setFailure(saved.error);
      setBusy(false);
      return;
    }
    void navigate("/recipes", { replace: true, state: { kind: "saved", name: proposal.draft.name ?? "" } });
  }

  const blockedFor = (code: string): boolean => proposal.blockers.some((b) => b.code === code);
  const newFoodBasis = (line: ImportLine): "g" | "ml" | null => {
    if (line.use.kind !== "new-food") return null;
    const useId = line.use.foodId;
    return proposal.newFoods.find((n) => n.proposal.input.id === useId)?.proposal.input.basis ?? null;
  };
  const uncounted = proposal.toTaste.length;
  const estimatedLines = proposal.estimated.lines.length;
  const unitName = (unit: string): string => tf(`unit.${unit as "g"}`);

  return (
    <>
      <p className={styles["lead"]}>
        {t("review.answered").replace("{model}", state.answer.model).replace("{s}", numberFormat(locale, { maximumFractionDigits: 1 }).format(state.ms / 1000))}
        {state.host !== null && ` · ${state.host}`}
      </p>
      <div className={styles["form"]}>
        <Section title={t("review.basics")}>
          <Field label={tf("recipe.name")} name="name" autoComplete="off" value={name ?? proposal.draft.name ?? ""} onChange={(event) => setName(event.target.value)} {...(blockedFor("name-missing") ? { error: t("review.needName") } : {})} />
          {proposal.estimated.fields.includes("name") && <ProvenanceBadge provenance="estimated" label={t("prov.estimated")} />}
          <Field
            label={tf("recipe.servings")}
            name="servings"
            inputMode="numeric"
            autoComplete="off"
            value={servings ?? (proposal.draft.servings === null ? "" : String(proposal.draft.servings))}
            onChange={(event) => setServings(event.target.value)}
            {...(blockedFor("servings-missing") ? { error: t("review.needServings") } : {})}
          />
          {proposal.estimated.fields.includes("servings") && servings === null && <ProvenanceBadge provenance="estimated" label={t("prov.estimated")} />}
        </Section>

        <Section title={t("review.ingredients")} meta={String(proposal.lines.length)} description={t("review.ingredientsHelp")}>
          <ul className={styles["list"]}>
            {proposal.lines.map((line) => {
              const choice = choices.get(line.index);
              const included = line.use.kind !== "left-out";
              const food = line.use.kind === "food" ? foodById.get(line.use.foodId) : undefined;
              const basis = newFoodBasis(line);
              const candidates = line.candidates.flatMap((c) => {
                const f = foodById.get(c.foodId);
                return f === undefined ? [] : [{ value: `food:${f.id}`, label: `${f.name}${f.brand === null ? "" : ` · ${f.brand}`} · ${String(c.score)}%` }];
              });
              const listed = new Set(candidates.map((c) => c.value));
              const others = foods
                .filter((f) => !listed.has(`food:${f.id}`))
                .sort((a, b) => a.name.localeCompare(b.name, locale, { sensitivity: "base" }))
                .map((f) => ({ value: `food:${f.id}`, label: f.brand === null ? f.name : `${f.name} · ${f.brand}` }));
              const options = [
                ...(selectorOf(line) === UNRESOLVED || !included ? [{ value: UNRESOLVED, label: t("line.choose") }] : []),
                ...candidates,
                { value: NEW, label: t("line.newFood").replace("{name}", line.name) },
                ...others,
              ];
              const status = quantityNote(t, line);
              return (
                <li key={line.index} className={styles["ingredient"]} data-included={included}>
                  <div className={styles["ingredientHead"]}>
                    <span className={styles["ingredientName"]}>{line.text}</span>
                    <Switch checked={included} onChange={(on) => setChoice(line.index, on ? { use: undefined } : { use: "leave-out" })}>
                      {t("line.include")}
                    </Switch>
                  </div>
                  <p className={styles["fieldHint"]}>
                    {line.state === "read" ? t("prov.read") : line.state === "user" ? t("prov.user") : t("prov.estimatedLine")}
                    {line.match === "matched" ? ` · ${t("line.matched")}` : line.match === "ambiguous" ? ` · ${t("line.ambiguous")}` : ` · ${t("line.missing")}`}
                  </p>
                  {included && (
                    <>
                      <SelectField
                        label={t("line.food")}
                        value={selectorOf(line)}
                        options={options}
                        onChange={(value) => setChoice(line.index, { use: value === NEW ? "new-food" : value.startsWith("food:") ? { foodId: value.slice(5) } : undefined })}
                      />
                      {line.use.kind === "new-food" && line.quantityStatus !== "to-taste" && <Badge>{completions.has(line.use.foodId) ? t("line.completedBadge") : t("line.newBadge")}</Badge>}
                      {line.use.kind === "new-food" && line.quantityStatus !== "to-taste" && (
                        <Button
                          variant="text"
                          onClick={() => {
                            if (line.use.kind !== "new-food") return;
                            setCompleting({ foodId: line.use.foodId, form: completions.get(line.use.foodId) ?? { ...emptyForm(basis ?? "g"), name: line.name } });
                          }}
                        >
                          {t("line.complete")}
                        </Button>
                      )}
                      {(line.use.kind === "food" || line.use.kind === "new-food") && line.amount.kind !== "to-taste" && (
                        <QuantityField
                          key={`${line.index}-${selectorOf(line)}`}
                          label={t("line.quantity")}
                          unitLabel={tf("qty.unit")}
                          units={unitsOfLine(food, basis)}
                          unitName={unitName}
                          messages={{ negative: tf("qty.negative"), notANumber: tf("qty.notANumber"), incompatible: tf("qty.incompatible") }}
                          decimalSeparator={locale === "it" ? "," : "."}
                          defaultValue={line.quantity}
                          onChange={(value) => setChoice(line.index, { quantity: value ?? undefined })}
                        />
                      )}
                      {status !== null && <p className={`${styles["fieldHint"]} ${status.problem ? styles["missing"] : ""}`}>{status.text}</p>}
                    </>
                  )}
                  {choice !== undefined && line.mergedInto !== null && <p className={styles["fieldHint"]}>{t("line.merged").replace("{n}", String(line.mergedInto + 1))}</p>}
                </li>
              );
            })}
          </ul>
          {proposal.omitted.ingredients > 0 && <Callout>{t("review.omitted").replace("{n}", String(proposal.omitted.ingredients))}</Callout>}
        </Section>

        {(uncounted > 0 || estimatedLines > 0 || proposal.newFoods.length > 0) && (
          <Callout title={t("review.noteTitle")}>
            {[
              estimatedLines > 0 ? t("review.estimated").replace("{n}", String(estimatedLines)) : null,
              uncounted > 0 ? t("review.toTaste").replace("{n}", String(uncounted)) : null,
              proposal.newFoods.length > 0 ? t("review.newFoods").replace("{n}", String(proposal.newFoods.length)) : null,
            ]
              .filter((x): x is string => x !== null)
              .join(" ")}
          </Callout>
        )}

        <Disclosure title={t("review.steps")} meta={proposal.draft.timeMinutes === null ? undefined : `${String(proposal.draft.timeMinutes)} min`}>
          <div className={styles["stack"]}>
            <TextAreaField label={tf("recipe.method")} name="method" rows={6} value={method ?? reading.steps.join("\n")} onChange={(event) => setMethod(event.target.value)} />
            <Field label={tf("recipe.time")} name="time" inputMode="numeric" autoComplete="off" value={time ?? (proposal.draft.timeMinutes === null ? "" : String(proposal.draft.timeMinutes))} onChange={(event) => setTime(event.target.value)} />
            {proposal.estimated.fields.includes("timeMinutes") && time === null && <ProvenanceBadge provenance="estimated" label={t("prov.estimated")} />}
            {proposal.omitted.steps > 0 && <Callout>{t("review.omittedSteps").replace("{n}", String(proposal.omitted.steps))}</Callout>}
          </div>
        </Disclosure>
        {proposal.confidence !== null && <p className={styles["fieldHint"]}>{t("review.confidence").replace("{level}", t(`confidence.${proposal.confidence}`))}{proposal.reason === null ? "" : ` · ${proposal.reason}`}</p>}
      </div>

      {proposal.status === "incomplete" && (
        <p className={styles["notice"]} role="status">
          <span className={styles["noticeText"]}>{blockersText(t, proposal)}</span>
        </p>
      )}
      {failure !== null && (
        <p className={`${styles["notice"]} ${styles["problem"]}`} role="alert">
          <span className={styles["noticeText"]}>
            {tf("edit.saveFailed")} {failure}
          </span>
        </p>
      )}
      {completing !== null && (
        <FillSheet
          runtime={runtime}
          id={null}
          form={completing.form}
          withPrice={false}
          onApply={(applied) => {
            setCompletions((current) => new Map(current).set(completing.foodId, applied.form));
            setCompleting(null);
          }}
          onClose={() => setCompleting(null)}
        />
      )}
      <ActionBar
        sticky
        primary={
          <Button busy={busy} disabled={proposal.status !== "ready"} onClick={() => void create()}>
            {t("review.create")}
          </Button>
        }
        destructive={<ConfirmAction label={t("review.discard")} prompt={t("review.discardPrompt")} confirmLabel={t("review.discardConfirm")} cancelLabel={t("review.keep")} onConfirm={() => void navigate("/recipes", { replace: true })} />}
      />
    </>
  );
}

/** What to say under a line about its quantity, when there is something to say. */
function quantityNote(t: (key: RecipeImportKey) => string, line: ImportLine): { readonly text: string; readonly problem: boolean } | null {
  if (line.use.kind === "left-out") return null;
  switch (line.quantityStatus) {
    case "ok":
      return null;
    case "to-taste":
      return { text: t("qty.toTaste"), problem: false };
    case "unstated":
      return { text: t("qty.unstated"), problem: true };
    case "other-unit": {
      const amount = line.amount.kind === "other-unit" ? line.amount : null;
      const as = amount === null ? "" : `${amount.amount === null ? "" : `${String(amount.amount)} `}${amount.unit}`.trim();
      return { text: t("qty.otherUnit").replace("{as}", as), problem: true };
    }
    case "not-convertible":
      return { text: t("qty.notConvertible"), problem: true };
  }
}

function blockersText(t: (key: RecipeImportKey) => string, proposal: RecipeImportProposal): string {
  const unresolved = proposal.blockers.filter((b) => b.code === "ingredient-unresolved").length;
  const quantities = proposal.blockers.filter((b) => b.code === "quantity-to-define").length;
  const parts = [
    proposal.blockers.some((b) => b.code === "no-ingredients") ? t("block.noIngredients") : null,
    unresolved > 0 ? t("block.unresolved").replace("{n}", String(unresolved)) : null,
    quantities > 0 ? t("block.quantities").replace("{n}", String(quantities)) : null,
    proposal.blockers.some((b) => b.code === "name-missing") ? t("review.needName") : null,
    proposal.blockers.some((b) => b.code === "servings-missing") ? t("review.needServings") : null,
  ];
  return parts.filter((x): x is string => x !== null).join(" ");
}
