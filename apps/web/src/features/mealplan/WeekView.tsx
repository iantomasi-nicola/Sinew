import { NUTRITION_TARGET_KEYS } from "@sinew/data";
import { useEffect, useState, type DragEvent } from "react";
import { Link } from "react-router";
import { moveItem, moveMealDay, swapMealDays, swapMeals } from "@sinew/domain";
import { SwipeRow } from "@sinew/ui";
import { swipeOf } from "../gestures/swipeOf";
import { Icon } from "../../icons/Icon";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { Library } from "./Library";
import { LIBRARY_TYPE, parsePick, refsOfPick } from "./library";
import { addRefs } from "./clipboard";
import { Deltas, Gaps } from "./Deltas";
import { buildWeek, weekGap, type DayModel, type SlotModel } from "./mealplan";
import styles from "./MealPlan.module.css";
import { skipSwipe } from "./skipSwipe";
import { mealKey, parseMeal } from "./planKeys";
import { Proposals } from "./Proposals";
import { QuietLink } from "./QuietLink";

const DAY_TYPE = "application/x-sinew-day";
const ITEM_TYPE = "application/x-sinew-item";
const MEAL_TYPE = "application/x-sinew-meal";
/** How close to the top or bottom edge of the window (px) a drag starts scrolling the page. */
const EDGE = 96;
const SPEED = 18;

/**
 * While something is being dragged, the page scrolls by itself when the pointer nears the top or bottom edge, so a day can be
 * carried to a row that is off screen (the old planner stopped scrolling, which made moving Monday to Sunday hard).
 */
function useEdgeScroll(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const onDragOver = (event: globalThis.DragEvent): void => {
      if (event.clientY > window.innerHeight - EDGE) window.scrollBy(0, SPEED);
      else if (event.clientY < EDGE) window.scrollBy(0, -SPEED);
    };
    document.addEventListener("dragover", onDragOver);
    return () => document.removeEventListener("dragover", onDragOver);
  }, [active]);
}

/** The seven days of a week as rows, the meals side by side: the day's totals and its distance from the limits on the left. */
export function WeekView({ controls }: { readonly controls: Controls }) {
  const { format, data, targets, place } = controls;
  const { t } = format;
  const week = buildWeek(place.date, data, targets);
  const [dragging, setDragging] = useState<"day" | "item" | "meal" | null>(null);
  const [over, setOver] = useState<string | null>(null);
  // What the day being dragged would do on the target now: Shift held turns «move» into «swap», and the target says which, so the result is seen before letting go.
  const [swapping, setSwapping] = useState(false);
  // The meal being dragged (its place is not readable from the drag data until the drop).
  const [carried, setCarried] = useState<string | null>(null);
  useEdgeScroll(dragging !== null);

  const onDropDay = (event: DragEvent, to: DayModel["day"]): void => {
    event.preventDefault();
    setOver(null);
    setDragging(null);
    const from = event.dataTransfer.getData(DAY_TYPE);
    if (from === "" || from === to) return;
    const day = week.find((d) => d.day === from);
    if (day === undefined) return;
    if (event.shiftKey) {
      void controls.perform({ kind: "swap-days", a: day.day, b: to }, (items) => swapMealDays(items, day.day, to), fill(t("da.swapped"), { a: format.dayLabel(day.day), b: format.dayLabel(to) }));
      return;
    }
    void controls.perform({ kind: "move-day", from: day.day, to }, (items) => moveMealDay(items, day.day, to), fill(t("da.moved"), { from: format.dayLabel(day.day), to: format.dayLabel(to) }));
  };

  const onDropCell = (event: DragEvent, day: DayModel["day"], slot: string): void => {
    event.preventDefault();
    setOver(null);
    setDragging(null);
    const meal = parseMeal(event.dataTransfer.getData(MEAL_TYPE));
    if (meal !== null) {
      setCarried(null);
      if (meal.day === day && meal.slot === slot) return;
      const here = { day, slot };
      const across = meal.day !== day;
      void controls.perform({ kind: "swap-meals", a: meal, b: here }, (items) => swapMeals(items, meal, here), fill(t("da.mealsSwapped"), { a: format.meal(meal, across), b: format.meal(here, across) }));
      return;
    }
    const picked = parsePick(event.dataTransfer.getData(LIBRARY_TYPE));
    if (picked !== null) {
      const refs = refsOfPick(picked, data);
      const name = picked.kind === "food" ? data.foods.get(picked.id)?.name : data.recipes.get(picked.id)?.name;
      if (!refs.ok || name === undefined) {
        controls.say(fill(t("mp.failed"), { reason: refs.ok ? "unknown" : refs.error }), true);
        return;
      }
      const ids = refs.value.map(() => controls.newId());
      void controls.perform({ kind: "add", name }, (items) => addRefs(items, refs.value, { day, slot }, ids), fill(t("add.done"), { name }));
      return;
    }
    const id = event.dataTransfer.getData(ITEM_TYPE);
    const line = id === "" ? undefined : week.flatMap((d) => d.slots.flatMap((s) => s.lines)).find((l) => l.item.id === id);
    if (line === undefined || (line.item.day === day && line.item.slot === slot)) return;
    void controls.perform({ kind: "move-item", name: line.name, day, slot }, (items) => moveItem(items, id, day, slot), fill(t("item.done"), { name: line.name }));
  };

  const weekTotal = weekGap(week, controls.targets);
  const accepts = (event: DragEvent, type: string): boolean => event.dataTransfer.types.includes(type);

  return (
    <>
    <Proposals controls={controls} days={week.map((d) => d.day)} />
    {weekTotal !== null && <Deltas deltas={weekTotal.deltas} coverage={weekTotal.coverage} format={format} compact period="week" caption={t("gap.week")} label={t("gap.weekAria")} open={(week[6]?.day ?? "") >= controls.today} />}
    <div className={styles["weekLayout"]} data-library={place.library || undefined}>
    <div className={styles["week"]}>
      {week.map((day) => {
        const isToday = day.day === controls.today;
        return (
          <article
            key={day.day}
            className={styles["weekDay"]}
            data-today={isToday || undefined}
            data-empty={day.items === 0 || undefined}
            data-drop={over === day.day || undefined}
            data-drop-label={over === day.day ? fill(t(swapping ? "dnd.swapDay" : "dnd.moveDay"), { day: format.dayLabel(day.day) }) : undefined}
            aria-label={format.dayLabel(day.day)}
            onDragOver={(event) => {
              if (accepts(event, DAY_TYPE)) {
                event.preventDefault();
                setSwapping(event.shiftKey);
                setOver(day.day);
              }
            }}
            onDragLeave={() => setOver((current) => (current === day.day ? null : current))}
            onDrop={(event) => (accepts(event, DAY_TYPE) ? onDropDay(event, day.day) : undefined)}
          >
            <header
              className={styles["dayHead"]}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData(DAY_TYPE, day.day);
                event.dataTransfer.effectAllowed = "move";
                setDragging("day");
              }}
              onDragEnd={() => {
                setDragging(null);
                setOver(null);
              }}
            >
              <div className={styles["dayTop"]}>
                <h2 className={styles["dayHeading"]}>
                  <Link className={styles["dayName"]} draggable={false} data-plan-day={day.day} aria-keyshortcuts="Shift+C Shift+V" to={controls.href({ view: "day", date: day.day, sheet: null, slot: null, item: null })}>
                    <span className={styles["weekday"]}>{format.weekday(day.day)}</span>
                    <span className={styles["dayNumber"]}>{format.dayNumber(day.day)}</span>
                  </Link>
                </h2>
                <QuietLink reveal icon="more" label={`${format.dayLabel(day.day)}: ${t("mp.dayActions")}`} to={controls.href({ sheet: "day", date: day.day })} />
              </div>
              {day.items > 0 && (
                <div className={styles["dayFigures"]}>
                  <p className={styles["dayKcal"]}>
                    <strong>{format.figure(day.planned.kcal)}</strong> <span className={styles["unit"]}>kcal</span>
                  </p>
                  <p className={styles["dayMacros"]}>
                    {NUTRITION_TARGET_KEYS.filter((k) => k !== "kcal").map((key) => (
                      <span key={key}>
                        <span className={styles["unit"]}>{t(`n.short.${key}`)}</span> {format.figure(day.planned[key])}
                      </span>
                    ))}
                  </p>
                  {day.cost !== null && (
                    <p className={styles["dayEaten"]}>
                      {t("mp.cost")} {format.cost(day.cost)}
                    </p>
                  )}
                  {day.treat !== null && (
                    <p className={styles["dayEaten"]} data-testid="week-treat">
                      {fill(t("treat.weekMark"), { kcal: format.fmt.number(Math.round(day.treat.kcal)) })}
                    </p>
                  )}
                  {day.consumed !== null && (
                    <p className={styles["dayEaten"]}>
                      {t("mp.eaten")} {format.figure(day.consumed.kcal)} kcal
                    </p>
                  )}
                  <Gaps model={day} format={format} compact open={day.day >= controls.today} />
                </div>
              )}
            </header>
            {day.items === 0 ? (
              <div className={styles["quickAdd"]}>
                <p className={styles["muted"]}>{t("mp.emptyDay")}</p>
                {day.slots.map((slot) => (
                  <Link key={slot.slot} className={styles["quickLink"]} data-plan-meal={mealKey({ day: day.day, slot: slot.slot })} data-plan-stop to={controls.href({ sheet: "add", date: day.day, slot: slot.slot })} aria-label={`${format.dayLabel(day.day)}: ${fill(t("mp.addTo"), { slot: format.slot(slot.slot) })}`}>
                    <Icon name="plus" />
                    <span aria-hidden="true">{format.slot(slot.slot)}</span>
                  </Link>
                ))}
              </div>
            ) : (
              <div className={styles["cells"]}>
                {day.slots.map((slot) => (
                  <Cell key={slot.slot} controls={controls} day={day} slot={slot} over={over === `${day.day}/${slot.slot}`} carried={carried} onCarry={setCarried} onOver={setOver} onDropCell={onDropCell} onDragging={setDragging} accepts={accepts} />
                ))}
              </div>
            )}
          </article>
        );
      })}
      <div className={styles["hints"]}>
        <p className={styles["note"]}>{t("mp.dragHint")}</p>
        <p className={styles["note"]}>{t("mp.dragHintSwap")}</p>
      </div>
    </div>
    {place.library && <Library controls={controls} onDragging={(active) => setDragging(active ? "item" : null)} />}
    </div>
    </>
  );
}

interface CellProps {
  readonly controls: Controls;
  readonly day: DayModel;
  readonly slot: SlotModel;
  readonly over: boolean;
  /** The meal being dragged (`day|slot`), if a meal is. */
  readonly carried: string | null;
  readonly onCarry: (meal: string | null) => void;
  readonly onOver: (key: string | null) => void;
  readonly onDropCell: (event: DragEvent, day: DayModel["day"], slot: string) => void;
  readonly onDragging: (kind: "item" | "meal" | null) => void;
  readonly accepts: (event: DragEvent, type: string) => boolean;
}

function Cell({ controls, day, slot, over, carried, onCarry, onOver, onDropCell, onDragging, accepts }: CellProps) {
  const { format } = controls;
  const { t } = format;
  const key = `${day.day}/${slot.slot}`;
  const mine = mealKey({ day: day.day, slot: slot.slot });
  // Dropping a meal here swaps it with this one; the target says so while the meal is over it.
  const overLabel = over && carried !== null && carried !== mine ? fill(t("dnd.swapMeal"), { meal: format.meal({ day: day.day, slot: slot.slot }, !carried.startsWith(day.day)) }) : undefined;
  const accepted = (event: DragEvent): boolean => accepts(event, ITEM_TYPE) || accepts(event, LIBRARY_TYPE) || accepts(event, MEAL_TYPE);
  return (
    <section
      className={styles["cell"]}
      data-empty={slot.lines.length === 0 || undefined}
      data-drop={over || undefined}
      data-drop-label={overLabel}
      aria-label={`${format.dayLabel(day.day)}, ${format.slot(slot.slot)}`}
      data-plan-meal={mealKey({ day: day.day, slot: slot.slot })}
      onDragOver={(event) => {
        if (accepted(event)) {
          event.preventDefault();
          event.stopPropagation();
          onOver(key);
        }
      }}
      onDrop={(event) => {
        if (accepted(event)) {
          event.stopPropagation();
          onDropCell(event, day.day, slot.slot);
        }
      }}
    >
      <div
        className={styles["cellHead"]}
        draggable
        title={t("dnd.mealHandle")}
        onDragStart={(event) => {
          event.dataTransfer.setData(MEAL_TYPE, mine);
          event.dataTransfer.effectAllowed = "move";
          onCarry(mine);
          onDragging("meal");
        }}
        onDragEnd={() => {
          onCarry(null);
          onDragging(null);
        }}
      >
        <div className={styles["cellHeading"]}>
          <h3 className={styles["cellTitle"]}>{format.slot(slot.slot)}</h3>
          {(slot.totals.kcal !== null || slot.cost !== null) && (
            <span className={styles["cellFigures"]}>
              {slot.totals.kcal !== null && (
                <span className={styles["cellKcal"]}>
                  {format.figure(slot.totals.kcal)} <span className={styles["unit"]}>kcal</span>
                </span>
              )}
              {slot.cost !== null && <span className={styles["cellCost"]}>{format.cost(slot.cost)}</span>}
            </span>
          )}
        </div>
        <div className={styles["cellActions"]}>
          <QuietLink reveal icon="more" label={`${fill(t("meal.menuAria"), { meal: format.slot(slot.slot) })} ${format.dayLabel(day.day)}`} to={controls.href({ sheet: "meal", date: day.day, slot: slot.slot, item: null, pick: null })} />
          <QuietLink reveal={slot.lines.length > 0} icon="plus" label={`${format.dayLabel(day.day)}: ${fill(t("mp.addTo"), { slot: format.slot(slot.slot) })}`} to={controls.href({ sheet: "add", date: day.day, slot: slot.slot })} />
        </div>
      </div>
      {slot.lines.length > 0 && (
        <ul className={styles["cellLines"]}>
          {slot.lines.map((line) => (
            <SwipeRow
              key={line.item.id}
              className={styles["cellLine"]}
              onSwipeAway={() => void controls.removeLine(line)}
              {...swipeOf("plan.remove")}
              {...skipSwipe(line, controls)}
              data-eaten={line.eaten || undefined}
              data-skipped={line.skipped || undefined}
              draggable={line.item.locked !== true}
              onDragStart={(event) => {
                event.dataTransfer.setData(ITEM_TYPE, line.item.id);
                event.dataTransfer.effectAllowed = "move";
                onDragging("item");
              }}
              onDragEnd={() => onDragging(null)}
            >
              <Link to={controls.href({ sheet: "item", item: line.item.id, date: day.day })} className={styles["lineLink"]} data-swipe-face="" data-plan-stop data-plan-item={line.item.id} aria-keyshortcuts="Delete">
                <span className={styles["lineName"]}>{format.entryName(line.name, line.ref)}</span>
                {/* A meal with one entry already shows its kcal on its heading: the entry gives only the quantity. */}
                <span className={styles["lineQty"]}>
                  {line.skipped && `${t("skip.word")} · `}
                  {format.quantity(line.ref)}
                  {slot.lines.length > 1 && line.kcal !== null && ` · ${format.fmt.number(Math.round(line.kcal))} kcal`}
                </span>
              </Link>
            </SwipeRow>
          ))}
        </ul>
      )}
    </section>
  );
}
