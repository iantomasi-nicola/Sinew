import type { NutritionLimits, NutritionTargetKey } from "@sinew/data";
import { addDays, dayTotals, FILL_SHORT_TOLERANCE, isIsoDate, OPTIMIZE_PRIORITIES, type IsoDate, type OptimizedFill, type OptimizePriority, type OptimizeResult } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Card, DayStrip, EmptyState, ErrorState, Field, List, ListItem, PageHeader, Section, SegmentedControl, Skeleton, Split } from "@sinew/ui";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { commit } from "../../mealplan/actions";
import { limitsFillInput } from "../../mealplan/fill";
import { useMealFormat } from "../../mealplan/format";
import { MEALPLAN_MESSAGES } from "../../mealplan/messages";
import type { Data } from "../../mealplan/mealplan";
import { useMealPlan } from "../../mealplan/useMealPlan";
import { fill } from "../../pantry/format";
import { CURRENCY } from "../../pantry/kitchen";
import { useToday } from "../../pantry/useKitchen";
import { parseEuro } from "../../shopping/money-input";
import { NoticeBar, useNotice } from "../Notice";
import styles from "../Nutrition.module.css";
import { OPTIMIZER_MESSAGES } from "./messages";
import { runOptimize, type OptimizeRun, type RunError } from "./run";

/** How many proposals are shown: enough to choose, not a catalogue. */
const SHOWN = 3;
/** The span of «week»: seven days from the chosen one. A longer search is not offered. */
const WEEK_DAYS = 7;
type Span = "day" | "week";

/** `/meals/optimize`: ways to fill the empty meals of a day within the limits, compared by closeness and cost. Nothing is written until one is added. */
export function Optimizer() {
  return <WithRuntime>{(runtime) => <Loader runtime={runtime} />}</WithRuntime>;
}

function Loader({ runtime }: { readonly runtime: AppRuntime }) {
  const { fmt } = useMealFormat(MEALPLAN_MESSAGES);
  const state = useMealPlan(runtime);
  if (state.status === "failed") return <ErrorState retry title={fmt.t("loading.failed")}>{fill(fmt.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;
  const shares = state.fillPreferences.status === "ok" ? state.fillPreferences.preferences.shares : {};
  return <Screen runtime={runtime} data={state.data} limits={state.targets.status === "ok" ? state.targets.targets : null} shares={shares} />;
}

interface ScreenProps {
  readonly runtime: AppRuntime;
  readonly data: Data;
  readonly limits: NutritionLimits | null;
  readonly shares: Readonly<Record<string, number>>;
}

type Search =
  | { readonly state: "idle" | "searching" }
  | { readonly state: "failed"; readonly reason: RunError }
  | { readonly state: "done"; readonly days: readonly IsoDate[]; readonly result: OptimizeResult };

const isPriority = (value: string | null): value is OptimizePriority => (OPTIMIZE_PRIORITIES as readonly (string | null)[]).includes(value);

function Screen({ runtime, data, limits, shares }: ScreenProps) {
  const t = useCatalog(OPTIMIZER_MESSAGES);
  const format = useMealFormat(MEALPLAN_MESSAGES);
  const today = useToday(runtime);
  const [params, setParams] = useSearchParams();
  const [budget, setBudget] = useState(params.get("max") ?? "");
  const [search, setSearch] = useState<Search>({ state: "idle" });
  const [notice, setNotice] = useNotice();
  const ctx = runtime.data.ctx;

  const askedDay = params.get("day");
  const day = isIsoDate(askedDay) && askedDay >= today ? askedDay : today;
  const askedPriority = params.get("by");
  const priority = isPriority(askedPriority) ? askedPriority : "limits";
  const span: Span = params.get("span") === "week" ? "week" : "day";
  const days = Array.from({ length: span === "week" ? WEEK_DAYS : 1 }, (_, i) => addDays(day, i));
  const most = parseEuro(budget);
  // What is on screen must answer the question that is on screen: any change starts again.
  const running = useRef<OptimizeRun | null>(null);
  const stop = (): void => {
    running.current?.cancel();
    running.current = null;
  };
  useEffect(() => {
    stop();
    setSearch({ state: "idle" });
    return stop;
  }, [day, span, priority, budget, data, limits]);
  const put = (key: string, value: string): void => {
    const next = new URLSearchParams(params);
    if (value === "") next.delete(key);
    else next.set(key, value);
    setParams(next, { replace: true });
  };

  const run = (): void => {
    if (limits === null || most === "invalid") return;
    const input = limitsFillInput(days, data, limits, today, () => ctx.newId(), shares);
    if (input === null) return;
    stop();
    setSearch({ state: "searching" });
    const started = runOptimize({ fill: input, prices: data.prices, currency: CURRENCY, priority, ...(most === null ? {} : { budget: most }) });
    running.current = started;
    void started.result.then((found) => {
      if (running.current !== started) return;
      running.current = null;
      setSearch(found.ok ? { state: "done", days, result: found.value } : { state: "failed", reason: found.error });
    });
  };
  const cancel = (): void => {
    stop();
    setSearch({ state: "idle" });
  };

  const apply = async (proposal: OptimizedFill): Promise<void> => {
    const added = await commit(ctx, { put: proposal.entries, remove: [] });
    if (!added.ok) return setNotice({ text: t("opt.failed"), error: true });
    const undo = async (): Promise<void> => {
      const back = await commit(ctx, { put: [], remove: proposal.entries.map((e) => e.id) });
      setNotice(back.ok ? { text: t("opt.undone") } : { text: t("opt.failed"), error: true });
    };
    setNotice({ text: fill(t("opt.applied"), { count: String(proposal.entries.length) }), undo });
  };

  const header = <PageHeader back={<BackLink to="/meals">{t("opt.back")}</BackLink>} title={t("opt.title")} subtitle={t("opt.lead")} />;
  if (limits === null) {
    return (
      <>
        {header}
        <EmptyState
          title={t("opt.noLimits")}
          action={
            <Link className={buttonClassName("filled")} to="/meals?sheet=targets">
              {t("opt.setLimits")}
            </Link>
          }
        >
          {t("opt.noLimitsBody")}
        </EmptyState>
      </>
    );
  }

  const aside = (
    <Card>
      <form
        className={styles["stack"]}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          run();
        }}
      >
        <SegmentedControl
          layout="fill"
          label={t("opt.span")}
          value={span}
          options={[
            { value: "day", label: t("opt.spanDay") },
            { value: "week", label: t("opt.spanWeek") },
          ]}
          onChange={(value) => put("span", value === "day" ? "" : value)}
        />
        <DayStrip format={format.dayStrip} label={t(span === "week" ? "opt.firstDay" : "opt.day")} anchor={day} value={day} min={today} onChange={(next) => put("day", next)} />
        <div className={styles["stack"]}>
          <SegmentedControl
            layout="fill"
            label={t("opt.priority")}
            value={priority}
            options={[
              { value: "limits", label: t("opt.limits") },
              { value: "cost", label: t("opt.cost") },
            ]}
            onChange={(value) => put("by", value === "limits" ? "" : value)}
          />
          {priority === "cost" && <p className={styles["note"]}>{t("opt.costNote")}</p>}
        </div>
        <Field
          label={t("opt.budget")}
          name="budget"
          inputMode="decimal"
          autoComplete="off"
          hint={t("opt.budgetHint")}
          {...(most === "invalid" ? { error: t("opt.budgetInvalid") } : {})}
          value={budget}
          onChange={(event) => {
            setBudget(event.target.value);
            put("max", event.target.value);
          }}
        />
        <ActionBar
          label={t("opt.title")}
          primary={
            <Button type="submit" busy={search.state === "searching"}>
              {t(search.state === "searching" ? "opt.searching" : "opt.search")}
            </Button>
          }
          {...(search.state === "searching" ? { secondary: <Button variant="text" onClick={cancel}>{t("opt.cancel")}</Button> } : {})}
        />
      </form>
    </Card>
  );

  return (
    <>
      {header}
      <Split asideStart aside={aside}>
        {(search.state === "idle" || search.state === "searching") && <EmptyState title={t("opt.ready")}>{t("opt.readyBody")}</EmptyState>}
        {search.state === "failed" && <ErrorState title={t("opt.none")}>{t(search.reason === "timeout" ? "opt.timeout" : "opt.searchFailed")}</ErrorState>}
        {search.state === "done" && search.result.proposals.length === 0 && <EmptyState title={t("opt.none")}>{t("opt.noneBody")}</EmptyState>}
        {search.state === "done" && search.result.proposals.length > 0 && (
          <>
            <p className={styles["note"]} role="status">
              {fill(t("opt.tried"), { count: String(search.result.tried) })}
            </p>
            {search.result.proposals.slice(0, SHOWN).map((proposal, index) => (
              <ProposalSection key={index} n={index + 1} proposal={proposal} days={search.days} data={data} onApply={() => void apply(proposal)} />
            ))}
          </>
        )}
      </Split>
      <NoticeBar notice={notice} undoLabel={t("opt.undo")} />
    </>
  );
}

interface ProposalProps {
  readonly n: number;
  readonly proposal: OptimizedFill;
  readonly days: readonly IsoDate[];
  readonly data: Data;
  readonly onApply: () => void;
}

function ProposalSection({ n, proposal, days, data, onApply }: ProposalProps) {
  const t = useCatalog(OPTIMIZER_MESSAGES);
  const format = useMealFormat(MEALPLAN_MESSAGES);
  const { fmt } = format;
  const { cost, missingPrice } = proposal;
  const money = cost === null ? t("opt.unknownCost") : `${cost.estimated ? "~" : ""}${fmt.money(cost.money)}`;
  const price = cost !== null && missingPrice.length > 0 ? fill(t("opt.atLeast"), { value: money }) : money;
  const shorts = proposal.fill.days.flatMap((d) => d.short).map((s) => fill(t("opt.shortItem"), { nutrient: format.t(`fill.n.${s.nutrient as NutritionTargetKey}`), total: fmt.number(s.total, 0), goal: fmt.number(s.goal, 0), unit: format.unit(s.nutrient as NutritionTargetKey) }));
  const many = days.length > 1;
  const name = (ref: OptimizedFill["entries"][number]["ref"]): string => (ref.kind === "food" ? data.foods.get(ref.foodId)?.name : ref.kind === "recipe" ? data.recipes.get(ref.recipeId)?.name : undefined) ?? format.t("mp.unknownFood");

  return (
    <Section title={fill(t("opt.proposal"), { n: String(n) })} meta={price}>
      <p className={styles["note"]}>{shorts.length === 0 ? fill(t("opt.reached"), { pct: fmt.number(FILL_SHORT_TOLERANCE * 100, 0) }) : fill(t("opt.short"), { list: shorts.join(", ") })}</p>
      {proposal.withinBudget === false && <p className={styles["error"]}>{t("opt.overBudget")}</p>}
      {days.map((day) => {
        const entries = proposal.entries.filter((e) => e.day === day);
        if (entries.length === 0) return null;
        const totals = dayTotals([...data.plan, ...proposal.entries], day, data.foods, data.recipes);
        const label = fill(t("opt.proposal"), { n: String(n) });
        return (
          <div key={day} className={styles["stack"]}>
            {many && <h3 className={styles["dayHead"]}>{fmt.day(day)}</h3>}
            <List label={many ? `${label} · ${fmt.day(day)}` : label}>
              {entries.map((entry) => (
                <ListItem key={entry.id} title={name(entry.ref)} description={format.slot(entry.slot)} value={format.quantity(entry.ref)} />
              ))}
            </List>
            {totals.ok && <p className={styles["note"]}>{fill(t("opt.dayTotal"), { kcal: fmt.number(totals.value.nutrients.kcal.total, 0), protein: fmt.number(totals.value.nutrients.protein.total, 0) })}</p>}
          </div>
        );
      })}
      {missingPrice.length > 0 && (
        <p className={styles["note"]}>
          {fill(t("opt.missingPrice"), { names: missingPrice.map((id) => data.foods.get(id)?.name ?? id).join(", ") })} <Link to="/meals/prices">{t("opt.addPrices")}</Link>
        </p>
      )}
      <Button className={styles["apply"] ?? ""} variant="tonal" aria-label={fill(t("opt.applyLabel"), { n: String(n) })} onClick={onApply}>
        {t("opt.apply")}
      </Button>
    </Section>
  );
}
