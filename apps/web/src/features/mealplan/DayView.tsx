import { NUTRITION_TARGET_KEYS } from "@sinew/data";
import { Button, Callout, Card, List, ListItem, Metric, QuietRow, Section, Split } from "@sinew/ui";
import type { PlanRef } from "@sinew/domain";
import { Link } from "react-router";
import { swipeOf } from "../gestures/swipeOf";
import { Icon } from "../../icons/Icon";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { Gaps } from "./Deltas";
import { EatToggle } from "./EatToggle";
import { LimitsInvite } from "./LimitsInvite";
import { buildDay, type Line, type OffPlanLine } from "./mealplan";
import styles from "./MealPlan.module.css";
import { mealKey } from "./planKeys";
import { Proposals } from "./Proposals";
import { QuietLink } from "./QuietLink";

/** One day: the meals with their foods and quantities, and a panel that sets what is planned against what was eaten and the limits. */
export function DayView({ controls }: { readonly controls: Controls }) {
  const { format, data, targets, place } = controls;
  const { t } = format;
  const model = buildDay(place.date, data, targets);

  const eaten = model.consumed;
  const macroKeys = NUTRITION_TARGET_KEYS.filter((key) => key !== "kcal");
  // One protagonist: the energy planned for the day. What was eaten is said once under it (never «0»), and per macro under its figure.
  // An empty day has no figures to show: the panel says so once (dashes for energy and three macros would be four empty numbers) and the meals below already invite the first entry.
  const summary = model.items === 0 && eaten === null && model.offPlan.length === 0 ? (
    <Card aria-label={t("mp.planned")}>
      <Callout flat title={t("mp.emptyDay")}>
        {t("mp.emptyDayBody")}
      </Callout>
      {!controls.limitsSet && place.sheet !== "targets" && <LimitsInvite controls={controls} nested />}
    </Card>
  ) : (
    <Card aria-label={t("mp.planned")}>
      <Metric
        size="display"
        label={t("mp.planned")}
        value={model.planned.kcal === null ? null : format.figure(model.planned.kcal)}
        unit={format.unit("kcal")}
        note={
          eaten === null ? (
            model.items > 0 && (
              <span>
                {t("mp.eaten")}: <span>{t("mp.notLogged")}</span>
              </span>
            )
          ) : (
            <span>
              {t("mp.eaten")} {format.figure(eaten.kcal)} {format.unit("kcal")}
            </span>
          )
        }
      />
      <dl className={styles["macros"]}>
        {macroKeys.map((key) => (
          <div key={key} className={styles["macro"]}>
            <dt>{t(`n.${key}`)}</dt>
            <dd>
              <span>
                {format.figure(model.planned[key])} <span className={styles["unit"]}>{format.unit(key)}</span>
              </span>
              {eaten !== null && (
                <span className={styles["macroEaten"]}>
                  {t("mp.eaten")} {format.figure(eaten[key])} {format.unit(key)}
                </span>
              )}
            </dd>
          </div>
        ))}
      </dl>
      {model.cost !== null && (
        <p className={styles["muted"]}>
          {t("mp.cost")} {format.cost(model.cost)}
        </p>
      )}
      {/* The compensation is declared, never hidden: a planned treat is in the totals and the limits, and the day says so. */}
      {model.treat !== null && (
        <p className={styles["muted"]} data-testid="treat-declared">
          {fill(t(model.treat.macrosUnknown ? "treat.declaredMacros" : "treat.declared"), { kcal: format.fmt.number(Math.round(model.treat.kcal)) })}
        </p>
      )}
      <Gaps model={model} format={format} open={place.date >= controls.today} />
      {!controls.limitsSet && place.sheet !== "targets" && <LimitsInvite controls={controls} nested />}
    </Card>
  );

  return (
    <Split aside={summary}>
      <Proposals controls={controls} days={[place.date]} />
      {model.slots.map((slot) => {
        const addLabel = fill(t("mp.addTo"), { slot: format.slot(slot.slot) });
        const addHref = controls.href({ sheet: "add", slot: slot.slot });
        return (
          <div key={slot.slot} className={styles["slotGroup"]} data-plan-meal={mealKey({ day: place.date, slot: slot.slot })}>
            <Section
              title={format.slot(slot.slot)}
              // One entry already says its kcal on its row; the meal's total is for two or more.
              meta={slot.totals.kcal === null || slot.lines.length < 2 ? undefined : `${format.figure(slot.totals.kcal)} ${format.unit("kcal")}${slot.cost === null ? "" : ` · ${format.cost(slot.cost)}`}`}
              action={
                <>
                  {slot.lines.length > 0 && <QuietLink icon="plus" label={addLabel} to={addHref} />}
                  <QuietLink icon="more" label={fill(t("meal.menuAria"), { meal: format.slot(slot.slot) })} to={controls.href({ sheet: "meal", slot: slot.slot, item: null, pick: null })} />
                </>
              }
            >
              {slot.lines.length === 0 ? (
                <Link className={styles["emptyAdd"]} to={addHref} aria-label={addLabel} data-plan-stop>
                  <Icon name="plus" />
                  <span aria-hidden="true">{addLabel}</span>
                </Link>
              ) : (
                <List label={format.slot(slot.slot)}>
                  {slot.lines.map((line) => (
                    <LineRow key={line.item.id} line={line} controls={controls} />
                  ))}
                </List>
              )}
            </Section>
          </div>
        );
      })}
      {/* What was eaten outside the plan, then the one way in: a quiet row like the one of Oggi, never a bold word that reads as a figure. */}
      <Section title={t("other.section")}>
        {model.offPlan.length > 0 && (
          <List label={t("other.section")}>
            {model.offPlan.map((line) => (
              <OffPlanRow key={line.entry.id} line={line} controls={controls} />
            ))}
          </List>
        )}
        <QuietRow>
          <Link to={controls.href({ sheet: "other", slot: null, item: null, pick: null })}>{t("other.open")}</Link>
        </QuietRow>
      </Section>
    </Split>
  );
}

function LineRow({ line, controls }: { readonly line: Line; readonly controls: Controls }) {
  const { format } = controls;
  const { t } = format;
  const macros = [
    line.protein === null ? null : `${format.t("n.short.protein")} ${format.fmt.number(Math.round(line.protein))} g`,
    line.carbs === null ? null : `${format.t("n.short.carbs")} ${format.fmt.number(Math.round(line.carbs))} g`,
    line.fat === null ? null : `${format.t("n.short.fat")} ${format.fmt.number(Math.round(line.fat))} g`,
  ].filter((x) => x !== null);
  const kcalOf = (ref: PlanRef): string => (ref.kind === "free" ? format.fmt.number(Math.round(ref.free.kcal)) : "");
  const quantity =
    line.eatenAs === null ? format.quantity(line.ref) : line.eatenAs.kind === "free" ? fill(t("eatas.insteadKcal"), { eaten: kcalOf(line.eatenAs), planned: kcalOf(line.ref) }) : fill(t("eatas.instead"), { eaten: format.quantity(line.eatenAs), planned: format.quantity(line.ref) });
  const more = line.problem === null;
  // Two levels, never a sentence broken over three lines: name, then the quantity; then the macros. Energy and cost sit at the end.
  return (
    <ListItem
      muted={line.problem !== null}
      onSwipeAway={() => void controls.removeLine(line)}
      {...swipeOf("plan.remove")}
      title={
        <Link to={controls.href({ sheet: "item", item: line.item.id })} data-plan-stop data-plan-item={line.item.id} aria-keyshortcuts="Delete">
          {format.entryName(line.name, line.ref)}
        </Link>
      }
      description={
        <>
          <span>
            {quantity}
            {line.item.locked === true && ` · ${t("mp.locked")}`}
          </span>
          {macros.length > 0 && <span>{macros.join(" · ")}</span>}
        </>
      }
      value={line.kcal === null ? "?" : `${format.fmt.number(Math.round(line.kcal))} kcal`}
      {...(line.cost === null ? {} : { valueNote: format.cost(line.cost) })}
      action={
        <>
          <EatToggle eaten={line.eaten} label={line.eaten ? t("eat.marked") : t("eat.mark")} onToggle={() => void controls.toggleEaten(line)} />
          {more ? <QuietLink icon="more" label={fill(t(line.eaten ? "eatas.fixAria" : "eatas.openAria"), { name: format.entryName(line.name, line.ref) })} to={controls.href({ sheet: "eat", item: line.item.id })} /> : <span className={styles["iconSlot"]} aria-hidden="true" />}
        </>
      }
    />
  );
}

/** Something eaten outside the plan: what it was, how much, where its numbers come from (for free energy), and a way to take it back. */
function OffPlanRow({ line, controls }: { readonly line: OffPlanLine; readonly controls: Controls }) {
  const { format } = controls;
  const { t } = format;
  const { entry } = line;
  const free = entry.free;
  const name = free !== undefined ? (line.name === "" ? t("other.freeKcal") : line.name) : line.name === "" ? t("mp.unknownFood") : line.name;
  const macros =
    free === undefined
      ? []
      : [
          free.protein === null ? null : `${t("n.short.protein")} ${format.fmt.number(Math.round(free.protein))} g`,
          free.carbs === null ? null : `${t("n.short.carbs")} ${format.fmt.number(Math.round(free.carbs))} g`,
          free.fat === null ? null : `${t("n.short.fat")} ${format.fmt.number(Math.round(free.fat))} g`,
        ].filter((x) => x !== null);
  const detail = free === undefined ? format.quantity(entry.ref) : [t(free.source === "estimated" ? "other.sourceEstimated" : "other.sourceDeclared"), ...macros].join(" · ");
  return (
    <ListItem
      {...swipeOf("log.remove")}
      onSwipeAway={() => void controls.takeBack(entry)}
      title={name}
      description={`${format.slot(entry.slot)} · ${detail}`}
      value={line.kcal === null ? "?" : `${format.fmt.number(Math.round(line.kcal))} kcal`}
      action={
        <Button variant="text" aria-label={fill(t("other.takeBackAria"), { name })} onClick={() => void controls.takeBack(entry)}>
          {t("other.takeBack")}
        </Button>
      }
    />
  );
}
