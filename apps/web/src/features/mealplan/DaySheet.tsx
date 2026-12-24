import { copyDay, moveMealDay, swapMealDays, swapMeals, type IsoDate } from "@sinew/domain";
import { ActionBar, Button, List, ListItem, Section, SegmentedControl, Sheet, DayStrip } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { slotsOf } from "./mealplan";
import styles from "./MealPlan.module.css";
import { SlotPick } from "./SlotPick";

type Mode = "copy" | "move" | "swap" | "meals";

const APPLY = { copy: "da.applyCopy", move: "da.applyMove", swap: "da.applySwap" } as const;
const HINT = { copy: "da.hintCopy", move: "da.hintMove", swap: "da.hintSwap" } as const;

/**
 * Copy, move or swap one day with another, or swap two meals. This is the way to do it without dragging: pick the action, pick the
 * destination (a week at a time), and apply with the one filled button, which says the verb and the day. One undoable step either way.
 */
export function DaySheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const from = place.date;
  // Coming from a meal («Scambia con un altro pasto», the S key) the sheet opens on swapping meals, with that meal chosen.
  const [mode, setMode] = useState<Mode>(place.slot !== null ? "meals" : "copy");
  const [to, setTo] = useState<IsoDate | null>(null);
  const [error, setError] = useState<string | null>(null);
  const slots = slotsOf(data.plan.filter((i) => i.day === place.date));
  const [first, setFirst] = useState<string>(place.slot ?? slots[0] ?? "breakfast");
  const [second, setSecond] = useState<string | null>(null);
  const [secondDay, setSecondDay] = useState<IsoDate>(place.date);
  const close = (): void => void navigate(controls.closeHref);

  const count = data.plan.filter((i) => i.day === from).length;
  const title = fill(t("da.title"), { day: format.dayLabel(from) });

  const apply = async (): Promise<void> => {
    if (mode === "meals") {
      if (second === null || (secondDay === from && second === first)) {
        setError(t("da.mealsNeed"));
        return;
      }
      const other = second;
      const here = { day: from, slot: first };
      const there = { day: secondDay, slot: other };
      const action = { kind: "swap-meals", a: here, b: there } as const;
      const done = await controls.perform(action, (items) => swapMeals(items, here, there), fill(t("da.mealsSwapped"), { a: format.meal(here, from !== secondDay), b: format.meal(there, from !== secondDay) }));
      if (done) close();
      else setError(t("da.locked"));
      return;
    }
    if (to === null || to === from) {
      setError(t("da.need"));
      return;
    }
    const labels = { from: format.dayLabel(from), to: format.dayLabel(to), a: format.dayLabel(from), b: format.dayLabel(to) };
    if (count === 0 && mode !== "swap") {
      setError(fill(t("da.nothing"), { day: labels.from }));
      return;
    }
    let done = false;
    if (mode === "copy") {
      const ids = Array.from({ length: count }, () => controls.newId());
      done = await controls.perform({ kind: "copy-day", from, to }, (items) => copyDay(items, from, to, ids), fill(t("da.copied"), labels));
    } else if (mode === "move") {
      done = await controls.perform({ kind: "move-day", from, to }, (items) => moveMealDay(items, from, to), fill(t("da.moved"), labels));
    } else {
      done = await controls.perform({ kind: "swap-days", a: from, b: to }, (items) => swapMealDays(items, from, to), fill(t("da.swapped"), labels));
    }
    if (done) close();
    else setError(mode === "swap" ? t("da.locked") : t("da.need"));
  };

  const hint =
    mode === "meals"
      ? second === null
        ? t("da.mealsNeed")
        : fill(t("da.hintSwapMeals"), { a: format.meal({ day: from, slot: first }, from !== secondDay), b: format.meal({ day: secondDay, slot: second }, from !== secondDay) })
      : to === null
        ? t("da.need")
        : fill(t(HINT[mode]), { from: format.dayLabel(from), to: format.dayLabel(to) });

  const primary =
    mode === "meals" ? t("da.applyMeals") : to === null ? t("da.apply") : fill(t(APPLY[mode]), { day: format.dayLabel(to) });
  const ready = mode === "meals" ? second !== null : to !== null;

  return (
    <Sheet
      title={title}
      subtitle={fill(t(count === 1 ? "da.countOne" : "da.countOther"), { count: String(count) })}
      closeLabel={t("mp.close")}
      onClose={close}
      actions={
        <ActionBar
          label={title}
          primary={
            <Button disabled={!ready} onClick={() => void apply()}>
              {primary}
            </Button>
          }
        />
      }
    >
      <Section title={t("da.section")}>
        <div className={styles["stack"]}>
          <SegmentedControl
            layout="fill"
            label={t("da.mode")}
            value={mode}
            options={[
              { value: "copy", label: t("da.copy") },
              { value: "move", label: t("da.move") },
              { value: "swap", label: t("da.swap") },
              { value: "meals", label: t("da.swapMeals") },
            ]}
            onChange={(value) => {
              setMode(value);
              setError(null);
            }}
          />
          {mode === "meals" ? (
            <>
              <SlotPick format={format} label={t("da.firstMeal")} slots={slots} value={first} onChange={setFirst} />
              <DayStrip
                format={format.dayStrip}
                label={t("da.secondDay")}
                anchor={from}
                value={secondDay}
                onChange={(day) => {
                  setSecondDay(day);
                  setSecond(null);
                }}
              />
              <SecondMeal controls={controls} day={secondDay} value={second} onChange={setSecond} />
            </>
          ) : (
            <DayStrip format={format.dayStrip} label={t("da.to")} anchor={from} value={to} onChange={setTo} origin={from} />
          )}
          <p className={styles["muted"]}>{hint}</p>
          {error !== null && (
            <p className={styles["error"]} role="alert">
              {error}
            </p>
          )}
        </div>
      </Section>
      <Section title={t("clip.section")}>
        <List label={t("clip.section")}>
          <ListItem
            title={
              <button
                type="button"
                disabled={count === 0}
                onClick={() => {
                  controls.copyDay(from);
                  close();
                }}
              >
                {fill(t("clip.copyDay"), { day: format.dayLabel(from) })}
              </button>
            }
          />
          <ListItem
            title={
              <button
                type="button"
                disabled={controls.dayClip === null}
                onClick={() => {
                  void controls.pasteDay(from);
                  close();
                }}
              >
                {fill(t("clip.pasteDay"), { day: format.dayLabel(from) })}
              </button>
            }
            description={controls.dayClip === null ? t("clip.dayNone") : undefined}
          />
        </List>
      </Section>
      <Section title={t("clear.day")}>
        <List label={t("clear.day")}>
          <ListItem
            title={
              <button
                type="button"
                disabled={count === 0}
                onClick={() => {
                  void controls.clearDay(from);
                  close();
                }}
              >
                {t("clear.day")}
              </button>
            }
            description={t("clear.dayHint")}
          />
        </List>
      </Section>
    </Sheet>
  );
}

/** The meal to swap with, among the meals of the chosen day; none is chosen until the person taps one. */
function SecondMeal({ controls, day, value, onChange }: { readonly controls: Controls; readonly day: IsoDate; readonly value: string | null; readonly onChange: (slot: string) => void }) {
  const { format, data } = controls;
  const slots = slotsOf(data.plan.filter((i) => i.day === day));
  return <SegmentedControl layout="fill" label={format.t("da.secondMeal")} value={value} options={slots.map((slot) => ({ value: slot, label: format.slot(slot) }))} onChange={onChange} />;
}
