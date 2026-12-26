import { dayTotals, type FillLimitsResult, type IsoDate, type PlanItem } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Callout, List, ListItem, Section, SegmentedControl, Sheet, Switch } from "@sinew/ui";
import { useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { FillWhy } from "./FillWhy";
import { fillDays, fromPantry, proposeFill, proposeFillToLimits } from "./fill";
import { addItems } from "./mealplan";
import styles from "./MealPlan.module.css";
import type { FillFrom } from "./url";

/** What one source proposes: the entries, what to say before and after them, and the days whose energy to show once filled. */
interface Proposal {
  readonly entries: readonly PlanItem[];
  readonly before: ReactNode;
  readonly after: ReactNode;
  readonly days: readonly IsoDate[];
}
type Proposed = { readonly ok: true; readonly value: Proposal } | { readonly ok: false; readonly error: string };

/**
 * «Fill the gaps»: the empty meals of the day or the week, filled from the person's HABITS or TOWARDS THE DAY'S LIMITS (the
 * source is in the URL, `from=limits`). It is a PROPOSAL, entry by entry: every entry can be left out, nothing is written until
 * the add button, and the whole is one undoable step.
 */
export function FillSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place } = controls;
  const { t, fmt } = format;
  const navigate = useNavigate();
  // The entries left out belong to one source: switching source starts again with everything chosen.
  const [left, setLeft] = useState<{ readonly from: FillFrom; readonly ids: ReadonlySet<string> }>({ from: place.fillFrom, ids: new Set() });
  const [error, setError] = useState<string | null>(null);
  const days = useMemo(() => fillDays(place.view, place.date), [place.view, place.date]);
  const proposal = useProposal(controls, days, place.fillFrom, place.seed);
  const close = (): void => void navigate(controls.closeHref);
  const scope = place.view === "week" ? fill(t("mp.weekOf"), { from: fmt.day(days[0] ?? place.date), to: fmt.day(days[days.length - 1] ?? place.date) }) : format.dayLabel(place.date);

  const leftIds = left.from === place.fillFrom ? left.ids : new Set<string>();
  const entries = proposal.ok ? proposal.value.entries : [];
  const chosen = entries.filter((e) => !leftIds.has(e.id));
  const toggle = (id: string, selected: boolean): void => {
    const ids = new Set(leftIds);
    if (selected) ids.delete(id);
    else ids.add(id);
    setLeft({ from: place.fillFrom, ids });
  };
  const apply = async (): Promise<void> => {
    const done = await controls.perform({ kind: "fill", count: chosen.length }, (items) => addItems(items, chosen), fill(t("fill.done"), { count: String(chosen.length) }));
    if (done) close();
    else setError(t("add.need"));
  };
  const name = (ref: PlanItem["ref"]): string => {
    if (ref.kind === "free") return ref.free.label ?? t("treat.name");
    return (ref.kind === "food" ? data.foods.get(ref.foodId)?.name : data.recipes.get(ref.recipeId)?.name) ?? t("mp.unknownFood");
  };
  const atHome = useMemo(() => fromPantry(data, controls.today), [data, controls.today]);
  const pantryOn = !(controls.fillPreferences.status === "ok" && controls.fillPreferences.preferences.ignorePantry === true);
  const max = controls.targets.kcal?.max;
  const energyAfter = (day: IsoDate): string => {
    const totals = dayTotals([...data.plan, ...chosen], day, data.foods, data.recipes);
    if (!totals.ok) return t("mp.unknownFood");
    const kcal = fmt.number(Math.round(totals.value.nutrients.kcal.total));
    return max === undefined ? fill(t("fill.dayAfterOpen"), { kcal }) : fill(t("fill.dayAfter"), { kcal, max: fmt.number(max) });
  };

  return (
    <Sheet
      title={t("fill.title")}
      subtitle={scope}
      closeLabel={t("mp.close")}
      onClose={close}
      actions={
        <ActionBar
          label={t("fill.title")}
          primary={
            // Towards limits that are not set there is nothing to add: the one thing to do is to set them.
            place.fillFrom === "limits" && !controls.limitsSet ? (
              <Link to={controls.href({ sheet: "targets" })} className={buttonClassName("filled")}>
                {t("mp.setLimits")}
              </Link>
            ) : (
              <Button disabled={chosen.length === 0} onClick={() => void apply()}>
                {fill(t("fill.apply"), { count: String(chosen.length) })}
              </Button>
            )
          }
        />
      }
    >
      <SegmentedControl<FillFrom>
        label={t("fill.from")}
        value={place.fillFrom}
        layout="fill"
        options={[
          { value: "habits", label: t("fill.fromHabits") },
          { value: "limits", label: t("fill.fromLimits") },
        ]}
        onChange={(fillFrom) => void navigate(controls.href({ sheet: "fill", fillFrom }), { replace: true })}
      />
      {!proposal.ok && (
        <p className={styles["error"]} role="alert">
          {fill(t("mp.failed"), { reason: proposal.error })}
        </p>
      )}
      {proposal.ok && proposal.value.before}
      {entries.length > 0 && (
        <Section title={t("fill.entries")} meta={fill(t("fill.count"), { chosen: String(chosen.length), total: String(entries.length) })}>
          <List label={t("fill.entries")}>
            {entries.map((entry) => (
              <ListItem
                key={entry.id}
                title={name(entry.ref)}
                description={`${format.meal({ day: entry.day, slot: entry.slot }, true)} · ${format.quantity(entry.ref)}${place.fillFrom === "limits" && pantryOn && atHome(entry.ref) ? ` · ${t("fill.fromPantry")}` : ""}`}
                action={
                  <Switch checked={!leftIds.has(entry.id)} onChange={(selected) => toggle(entry.id, selected)}>
                    <span className={styles["srOnly"]}>{`${format.meal({ day: entry.day, slot: entry.slot }, true)}: ${name(entry.ref)}`}</span>
                  </Switch>
                }
              />
            ))}
          </List>
        </Section>
      )}
      {proposal.ok && proposal.value.days.length > 0 && (
        <Section title={t("fill.after")}>
          <List label={t("fill.after")}>
            {proposal.value.days.map((day) => (
              <ListItem key={day} title={format.dayLabel(day)} value={energyAfter(day)} />
            ))}
          </List>
        </Section>
      )}
      {proposal.ok && proposal.value.after}
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}

/** The proposal of the chosen source, worked out once per change of the plan, the days or the source. */
function useProposal(controls: Controls, days: readonly IsoDate[], from: FillFrom, seed: number): Proposed {
  const { format, data, today, ctx, targets, limitsSet, fillPreferences } = controls;
  // Strings, so the memo is not redone at every render (the link function is made anew each time).
  const sharesHref = controls.href({ sheet: "shares", fillFrom: "limits", seed });
  const againHref = controls.href({ sheet: "fill", fillFrom: "limits", seed: seed + 1 });
  const backHref = controls.href({ sheet: "fill", fillFrom: "limits", seed: seed - 1 });
  const shares = fillPreferences.status === "ok" ? fillPreferences.preferences.shares : NO_SHARES;
  const ignorePantry = fillPreferences.status === "ok" && fillPreferences.preferences.ignorePantry === true;
  const skippedMeals = fillPreferences.status === "ok" ? fillPreferences.preferences.skippedMeals : undefined;
  const maxConsecutiveDays = fillPreferences.status === "ok" ? fillPreferences.preferences.maxConsecutiveDays : undefined;
  return useMemo((): Proposed => {
    const { t } = format;
    if (from === "habits") {
      const made = proposeFill(days, data, today, () => ctx.newId());
      if (!made.ok) return made;
      const { entries, unfilled, basis } = made.value;
      const before = (
        <>
          <p className={styles["muted"]}>{t("fill.lead")}</p>
          {basis === 0 && <Callout>{t("fill.noHabits")}</Callout>}
          {basis > 0 && entries.length === 0 && <Callout>{t("fill.nothing")}</Callout>}
        </>
      );
      const after =
        unfilled.length > 0 && basis > 0 ? (
          <p className={styles["muted"]}>
            {t("fill.unfilled")} {unfilled.map((u) => format.meal(u, true)).join(", ")}
          </p>
        ) : null;
      return { ok: true, value: { entries, days: [], before, after } };
    }
    const lead = <p className={styles["muted"]}>{t("fill.limitsLead")}</p>;
    const only = (note: ReactNode): Proposed => ({ ok: true, value: { entries: [], days: [], before: <>{lead}{note}</>, after: null } });
    if (!limitsSet) {
      return only(
        <Callout>{t("fill.noLimits")}</Callout>,
      );
    }
    const made = proposeFillToLimits(days, data, targets, today, () => ctx.newId(), { seed, shares, ignorePantry, ...(skippedMeals === undefined ? {} : { skippedMeals }), ...(maxConsecutiveDays === undefined ? {} : { maxConsecutiveDays }) });
    if (!made.ok) return made;
    const result = made.value;
    if (result === null) return only(<Callout>{t("fill.limitsNothing")}</Callout>);
    const { candidates } = result;
    const name = (c: { readonly kind: "food" | "recipe"; readonly id: string }): string => (c.kind === "food" ? data.foods.get(c.id)?.name : data.recipes.get(c.id)?.name) ?? t("mp.unknownFood");
    const assumed = candidates.used.filter((c) => c.portion === "assumed").map(name);
    const wholeMeals = candidates.used.filter((c) => c.kind === "recipe" && c.roles.length > 1).map(name);
    const missing = candidates.skipped.filter((s) => s.reason === "missing-data").length;
    const notFilled = result.days.filter((d) => d.status === "missing-data").map((d) => format.dayLabel(d.day));
    const empty = result.days.flatMap((d) => (d.status === "missing-data" ? [] : d.empty.map((slot) => format.meal({ day: d.day, slot }, true))));
    const some = result.entries.length > 0;
    // The optimiser works on one day.
    const day = days.length === 1 ? days[0] : undefined;
    const before = (
      <>
        {lead}
        {candidates.used.length === 0 && <Callout>{t("fill.noRoles")}</Callout>}
        {candidates.used.length > 0 && !some && <Callout>{t("fill.limitsNothing")}</Callout>}
        {some && (
          <div className={styles["proposals"]}>
            <Link to={againHref} replace className={buttonClassName("tonal")}>
              {t("fill.again")}
            </Link>
            {seed > 1 && (
              <Link to={backHref} replace className={buttonClassName("text")}>
                {t("fill.back")}
              </Link>
            )}
            {seed > 1 && <span className={styles["muted"]}>{fill(t("fill.proposalNumber"), { n: String(seed) })}</span>}
          </div>
        )}
      </>
    );
    const after = (
      <>
        {some && empty.length > 0 && (
          <p className={styles["muted"]}>
            {t("fill.limitsUnfilled")} {empty.join(", ")}
          </p>
        )}
        {notFilled.length > 0 && <p className={styles["muted"]}>{fill(t("fill.dayMissing"), { days: notFilled.join(", ") })}</p>}
        {assumed.length > 0 && <p className={styles["muted"]}>{fill(t("fill.assumed"), { names: assumed.join(", ") })}</p>}
        {wholeMeals.length > 0 && <p className={styles["muted"]}>{fill(t("fill.wholeMeal"), { names: wholeMeals.join(", ") })}</p>}
        {candidates.withoutRole > 0 && <p className={styles["muted"]}>{fill(t("fill.withoutRole"), { count: String(candidates.withoutRole) })}</p>}
        {missing > 0 && <p className={styles["muted"]}>{fill(t("fill.missingData"), { count: String(missing) })}</p>}
        {(data.movements?.length ?? 0) > 0 && (
          <Section title={t("fill.pantryRow")}>
            <List label={t("fill.pantryRow")}>
              <ListItem
                title={t("fill.pantryPrefer")}
                description={ignorePantry ? t("fill.pantryIgnored") : t("fill.pantry")}
                action={
                  <Switch checked={!ignorePantry} onChange={(prefer) => void controls.setIgnorePantry(!prefer)}>
                    <span className={styles["srOnly"]}>{t("fill.pantryPrefer")}</span>
                  </Switch>
                }
              />
            </List>
          </Section>
        )}
        {candidates.excluded.length > 0 && (
          <Section title={t("fill.excludedRow")} meta={String(candidates.excluded.length)}>
            <List label={t("fill.excludedRow")}>
              {candidates.excluded.map((c) => (
                <ListItem
                  key={`${c.kind}:${c.id}`}
                  title={name(c)}
                  action={
                    <Button variant="text" onClick={() => void controls.mark(c.kind, c.id, null)}>
                      {t("fill.readmit")}
                    </Button>
                  }
                />
              ))}
            </List>
          </Section>
        )}
        {candidates.used.length > 0 && (
          <Section title={t("fill.sharesRow")}>
            <List label={t("fill.sharesRow")}>
              <ListItem title={<Link to={sharesHref}>{t("fill.sharesEdit")}</Link>} description={t(sharesNote(result.shares))} />
              {day !== undefined && <ListItem title={<Link to={`/meals/optimize?day=${day}`}>{t("fill.optimize")}</Link>} />}
            </List>
          </Section>
        )}
        <FillWhy result={result} controls={controls} />
      </>
    );
    const filledDays = result.days.filter((d) => d.status === "filled").map((d) => d.day);
    return { ok: true, value: { entries: result.entries, days: filledDays, before, after } };
  }, [from, days, data, today, ctx, targets, limitsSet, format, sharesHref, againHref, backHref, seed, shares, ignorePantry, skippedMeals, maxConsecutiveDays]);
}

const NO_SHARES: Readonly<Record<string, number>> = Object.freeze({});

/** What the shares of the meals follow: the person's choice, the energy planned in the last weeks, or the defaults. */
function sharesNote(shares: FillLimitsResult["shares"]): "fill.sharesCustom" | "fill.sharesPlan" | "fill.sharesDefault" {
  if (shares.some((s) => s.source === "custom")) return "fill.sharesCustom";
  return shares.some((s) => s.source === "plan") ? "fill.sharesPlan" : "fill.sharesDefault";
}
