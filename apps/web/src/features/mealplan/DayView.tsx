import { addDays, type PlanRef } from "@sinew/domain";
import { Button, buttonClassName, Callout, Card, IconButton, List, ListItem, QuietRow, Section, SegmentedControl } from "@sinew/ui";
import { Link, useNavigate } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import { swipeOf } from "../gestures/swipeOf";
import { Icon } from "../../icons/Icon";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { Gaps } from "./Deltas";
import { detailFigures, diaryBars, eatenInSlot, plannedFigures } from "./diary";
import { DIARY_MESSAGES } from "./diary-messages";
import { EatToggle } from "./EatToggle";
import { LimitsInvite } from "./LimitsInvite";
import { MacroBars } from "./MacroBars";
import { buildDay, verdictOf, type Line, type OffPlanLine } from "./mealplan";
import styles from "./MealPlan.module.css";
import { skipSwipe } from "./skipSwipe";
import { mealKey } from "./planKeys";
import { Proposals } from "./Proposals";
import { QuietLink } from "./QuietLink";

/** One day, as a diary: a fixed header (day, energy and macro bars of what was EATEN against the goals), one card per meal with its totals, and one tap to add. */
export function DayView({ controls }: { readonly controls: Controls }) {
  const { format, data, targets, place } = controls;
  const { t } = format;
  const d = useCatalog(DIARY_MESSAGES);
  const navigate = useNavigate();
  const model = buildDay(place.date, data, targets);
  const open = place.date >= controls.today;
  const bars = diaryBars(model, targets);
  const eaten = model.consumed;
  const extra = place.detail ? detailFigures(place.date, data) : [];
  const planned = place.detail ? plannedFigures(model, data) : [];
  const empty = model.items === 0 && eaten === null && model.offPlan.length === 0;
  const planVerdict = verdictOf(model.deltas);

  const step = (days: number): string => controls.href({ date: addDays(place.date, days), sheet: null, slot: null, item: null });
  const header = (
    <div className={styles["diaryHeader"]}>
      <div className={styles["diaryNav"]}>
        <IconButton label={t("mp.prev")} onClick={() => void navigate(step(-1))}>
          <Icon name="back" />
        </IconButton>
        <span className={styles["diaryDate"]} aria-live="polite">
          {format.weekday(place.date, "long")} {format.fmt.day(place.date)}
        </span>
        <IconButton label={t("mp.next")} onClick={() => void navigate(step(1))}>
          <Icon name="forward" />
        </IconButton>
        {place.date !== controls.today && (
          <Link className={buttonClassName("text")} to={controls.href({ date: controls.today, sheet: null, slot: null, item: null })}>
            {t("mp.today")}
          </Link>
        )}
        <QuietLink icon="more" label={`${format.dayLabel(place.date)}: ${t("mp.dayActions")}`} to={controls.href({ sheet: "day" })} />
      </div>
      <MacroBars bars={bars} format={format} open={open} />
      {model.items > 0 && model.planned.kcal !== null && (
        <p className={styles["muted"]}>
          {fill(d("dy.planned"), { value: format.figure(model.planned.kcal) })}
          {/* In the details the gap section says the verdict; said here too it would be the same words twice. */}
          {!place.detail && planVerdict !== null && planVerdict !== "ok" && ` · ${format.verdictWord(planVerdict)}`}
        </p>
      )}
      {model.cost !== null && (
        <p className={styles["muted"]}>
          {t("mp.cost")} {format.cost(model.cost)}
        </p>
      )}
      {model.treat !== null && (
        <p className={styles["muted"]} data-testid="treat-declared">
          {fill(t(model.treat.macrosUnknown ? "treat.declaredMacros" : "treat.declared"), { kcal: format.fmt.number(Math.round(model.treat.kcal)) })}
        </p>
      )}
    </div>
  );

  return (
    <div className={styles["diary"]}>
      <div className={styles["diarySummary"]}>{header}</div>
      <div className={styles["diaryBody"]}>
        <SegmentedControl
          label={d("dy.mode")}
          layout="fill"
          value={place.detail ? "detail" : "base"}
          options={[
            { value: "base", label: d("dy.mode.base") },
            { value: "detail", label: d("dy.mode.detail") },
          ]}
          onChange={(mode) => void navigate(controls.href({ detail: mode === "detail" }), { replace: true })}
        />
        {empty && (
          <Card aria-label={t("mp.planned")}>
            <Callout flat title={t("mp.emptyDay")}>
              {t("mp.emptyDayBody")}
            </Callout>
          </Card>
        )}
        {!controls.limitsSet && place.sheet !== "targets" && (
          <Card>
            <LimitsInvite controls={controls} nested />
          </Card>
        )}
        {place.detail && model.items + model.offPlan.length > 0 && (
          <Section title={d("dy.gapTitle")}>
            <Gaps model={model} format={format} open={open} />
          </Section>
        )}
        {planned.length > 0 && (
          <Section title={d("dy.plannedTitle")}>
            <dl className={styles["extras"]}>
              {planned.map((figure) => (
                <div key={figure.key} className={styles["extra"]}>
                  <dt>{figure.key === "fibre" ? d("dy.fibre") : t(`n.${figure.key}`)}</dt>
                  <dd>{figure.planned === null ? "–" : `${format.figure(figure.planned)} g`}</dd>
                </div>
              ))}
            </dl>
          </Section>
        )}
        {place.detail && (
          <Section title={d("dy.detailTitle")}>
            {extra.length === 0 ? (
              <p className={styles["muted"]}>{d("dy.empty")}</p>
            ) : (
              <>
                <dl className={styles["extras"]}>
                  {extra.map((figure) => (
                    <div key={figure.key} className={styles["extra"]}>
                      <dt>{d(`dy.${figure.key}`)}</dt>
                      <dd>{figure.eaten === null ? "–" : `${format.figure(figure.eaten)} g`}</dd>
                    </div>
                  ))}
                </dl>
                <p className={styles["muted"]}>{d("dy.detailHint")}</p>
              </>
            )}
          </Section>
        )}
        <Proposals controls={controls} days={[place.date]} />
        {model.slots.map((slot) => {
          const addLabel = fill(d("dy.addFoodTo"), { slot: format.slot(slot.slot) });
          const addHref = controls.href({ sheet: "add", slot: slot.slot });
          const done = eatenInSlot(place.date, slot.slot, data);
          const totals = done ?? slot.totals;
          // One entry already says its kcal and macros on its row: the total of the meal is for two or more.
          const shown = slot.lines.length >= 2;
          return (
            <div key={slot.slot} className={styles["slotGroup"]} data-plan-meal={mealKey({ day: place.date, slot: slot.slot })}>
              <Section
                title={format.slot(slot.slot)}
                action={<QuietLink icon="more" label={fill(t("meal.menuAria"), { meal: format.slot(slot.slot) })} to={controls.href({ sheet: "meal", slot: slot.slot, item: null, pick: null })} />}
              >
                {slot.lines.length > 0 && (
                  <List label={format.slot(slot.slot)}>
                    {slot.lines.map((line) => (
                      <LineRow key={line.item.id} line={line} controls={controls} />
                    ))}
                  </List>
                )}
                {shown && (
                  <dl className={styles["mealTotals"]} aria-label={`${format.slot(slot.slot)}: ${d(done !== null ? "dy.mealEaten" : "dy.mealPlanned")}`} data-source={done !== null ? "eaten" : "planned"}>
                    {(["carbs", "protein", "fat", "kcal"] as const).map((key) => (
                      <div key={key} className={styles["mealTotal"]}>
                        <dt>{key === "kcal" ? d("dy.cal") : t(`n.${key}`)}</dt>
                        <dd>
                          {format.figure(totals[key])} {format.unit(key)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
                {shown && done === null && <p className={styles["muted"]}>{d("dy.mealPlanned")}</p>}
                <Link className={styles["emptyAdd"]} to={addHref} aria-label={addLabel} data-plan-stop={slot.lines.length === 0 ? true : undefined}>
                  <Icon name="plus" />
                  <span aria-hidden="true">{d("dy.addFood")}</span>
                </Link>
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
      </div>
    </div>
  );
}

function LineRow({ line, controls }: { readonly line: Line; readonly controls: Controls }) {
  const { format } = controls;
  const { t } = format;
  const macros = [
    line.carbs === null ? null : `${format.t("n.short.carbs")} ${format.fmt.number(Math.round(line.carbs))} g`,
    line.protein === null ? null : `${format.t("n.short.protein")} ${format.fmt.number(Math.round(line.protein))} g`,
    line.fat === null ? null : `${format.t("n.short.fat")} ${format.fmt.number(Math.round(line.fat))} g`,
  ].filter((x) => x !== null);
  const kcalOf = (ref: PlanRef): string => (ref.kind === "free" ? format.fmt.number(Math.round(ref.free.kcal)) : "");
  const quantity =
    line.eatenAs === null ? format.quantity(line.ref) : line.eatenAs.kind === "free" ? fill(t("eatas.insteadKcal"), { eaten: kcalOf(line.eatenAs), planned: kcalOf(line.ref) }) : fill(t("eatas.instead"), { eaten: format.quantity(line.eatenAs), planned: format.quantity(line.ref) });
  const more = line.problem === null;
  // Two levels, never a sentence broken over three lines: name, then the quantity; then the macros. Energy and cost sit at the end.
  return (
    <ListItem
      muted={line.problem !== null || line.skipped}
      onSwipeAway={() => void controls.removeLine(line)}
      {...swipeOf("plan.remove")}
      {...skipSwipe(line, controls)}
      title={
        <Link to={controls.href({ sheet: "item", item: line.item.id })} data-plan-stop data-plan-item={line.item.id} aria-keyshortcuts="Delete">
          {format.entryName(line.name, line.ref)}
        </Link>
      }
      description={
        <>
          <span>
            {line.skipped && <strong className={styles["skippedWord"]}>{t("skip.word")} · </strong>}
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
          {line.skipped ? (
            <EatToggle icon="restore" eaten={false} label={fill(t("skip.restoreAria"), { name: format.entryName(line.name, line.ref) })} text={t("skip.restore")} onToggle={() => void controls.skipLine(line, false)} />
          ) : (
            <EatToggle eaten={line.eaten} label={line.eaten ? t("eat.marked") : t("eat.mark")} onToggle={() => void controls.toggleEaten(line)} />
          )}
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
