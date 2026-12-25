import { addDays, createRecurringMeal, recurringFromMeal, weekdayIndex, type RecurringMeal } from "@sinew/domain";
import { ActionBar, Button, Callout, Chip, ConfirmAction, Disclosure, Field, List, ListItem, Section, Sheet } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { mondayOf, nameOfRef } from "./mealplan";
import styles from "./MealPlan.module.css";

/**
 * «Pasti ricorrenti»: the meals the person repeats on some days of the week. A rule never writes the plan; the day shows it as a
 * proposal and one tap confirms it. From a meal's own menu (`slot` in the URL) the sheet starts with «repeat this meal»; below, every
 * rule with its days, a pause and its removal.
 */
export function RecurringSheet({ controls }: { readonly controls: Controls }) {
  const { format, place, recurring } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const close = (): void => void navigate(controls.closeHref);
  const meal = place.slot === null ? null : { day: place.date, slot: place.slot };
  const hasMeal = meal !== null && controls.data.plan.some((item) => item.day === meal.day && item.slot === meal.slot);
  return (
    <Sheet title={t("rec.title")} subtitle={t("rec.lead")} closeLabel={t("mp.close")} onClose={close}>
      {meal !== null && hasMeal && <MakeFromMeal controls={controls} meal={meal} />}
      {meal !== null && !hasMeal && <Callout>{fill(t("rec.emptyMeal"), { meal: format.meal(meal, true) })}</Callout>}
      <Section title={t("rec.list")} meta={recurring.ready ? String(recurring.list.length) : undefined}>
        {recurring.ready && recurring.list.length === 0 ? (
          <Callout title={t("rec.none")}>{t("rec.noneBody")}</Callout>
        ) : (
          <List label={t("rec.list")}>
            {recurring.list.map((rule) => (
              <Rule key={rule.id} controls={controls} rule={rule} />
            ))}
          </List>
        )}
      </Section>
    </Sheet>
  );
}

function Weekdays({ controls, value, onChange, label }: { readonly controls: Controls; readonly value: readonly number[]; readonly onChange: (days: readonly number[]) => void; readonly label: string }) {
  const { format } = controls;
  const monday = mondayOf(controls.place.date);
  return (
    <div className={styles["choices"]} role="group" aria-label={label}>
      {Array.from({ length: 7 }, (_, index) => (
        <Chip key={index} selected={value.includes(index)} onToggle={(on) => onChange(on ? [...value, index].sort((a, b) => a - b) : value.filter((d) => d !== index))}>
          {format.weekday(addDays(monday, index))}
        </Chip>
      ))}
    </div>
  );
}

function MakeFromMeal({ controls, meal }: { readonly controls: Controls; readonly meal: { readonly day: Controls["today"]; readonly slot: string } }) {
  const { format, data } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const [name, setName] = useState(format.slot(meal.slot));
  const [days, setDays] = useState<readonly number[]>(() => [weekdayIndex(meal.day)]);
  const [id] = useState(() => controls.newId());
  const items = data.plan.filter((item) => item.day === meal.day && item.slot === meal.slot);
  const made = recurringFromMeal(data.plan, meal, { id, name, weekdays: days });
  const save = async (): Promise<void> => {
    if (!made.ok) return;
    const done = await controls.saveRecurring(made.value, fill(t("rec.saved"), { name: made.value.name }));
    if (done) void navigate(controls.href({ sheet: "recurring", slot: null, item: null, pick: null }), { replace: true });
  };
  return (
    <Section title={fill(t("rec.fromMeal"), { meal: format.meal(meal, true) })}>
      <div className={styles["stack"]}>
        <p className={styles["muted"]}>{items.map((item) => format.entryName(nameOfRef(item.ref, data), item.ref)).join(" · ")}</p>
        <Field label={t("rec.name")} value={name} maxLength={80} autoComplete="off" onChange={(event) => setName(event.target.value)} />
        <Weekdays controls={controls} value={days} onChange={setDays} label={t("rec.days")} />
      </div>
      <ActionBar label={t("rec.title")} primary={<Button disabled={!made.ok} onClick={() => void save()}>{t("rec.save")}</Button>} />
    </Section>
  );
}

function Rule({ controls, rule }: { readonly controls: Controls; readonly rule: RecurringMeal }) {
  const { format, data } = controls;
  const { t } = format;
  const monday = mondayOf(controls.place.date);
  const days = rule.weekdays.length === 7 ? t("rec.everyDay") : rule.weekdays.map((d) => format.weekday(addDays(monday, d))).join(" ");
  const change = async (patch: Partial<Pick<RecurringMeal, "weekdays" | "paused">>, done: string): Promise<void> => {
    const next = createRecurringMeal({ ...rule, ...patch });
    if (!next.ok) {
      controls.say(fill(t("mp.failed"), { reason: next.error }), true);
      return;
    }
    await controls.saveRecurring(next.value, done);
  };
  return (
    <ListItem
      muted={rule.paused}
      title={rule.name}
      description={
        <>
          <span>{`${format.slot(rule.slot)} · ${days}`}</span>
          <span>{rule.refs.map((ref) => format.entryName(nameOfRef(ref, data), ref)).join(" · ")}</span>
          {rule.paused && <span>{t("rec.pausedNote")}</span>}
        </>
      }
    >
      <Disclosure title={t("rec.edit")} flush>
        <div className={styles["stack"]}>
          <Weekdays
            controls={controls}
            value={rule.weekdays}
            onChange={(next) => void change({ weekdays: next }, fill(t("rec.changed"), { name: rule.name }))}
            label={t("rec.days")}
          />
          <Button variant="tonal" onClick={() => void change({ paused: !rule.paused }, fill(t(rule.paused ? "rec.resumed" : "rec.paused"), { name: rule.name }))}>
            {t(rule.paused ? "rec.resume" : "rec.pause")}
          </Button>
          <ConfirmAction
            label={t("rec.delete")}
            prompt={fill(t("rec.deletePrompt"), { name: rule.name })}
            confirmLabel={t("rec.deleteConfirm")}
            cancelLabel={t("tpl.cancel")}
            onConfirm={() => void controls.deleteRecurring(rule)}
          />
        </div>
      </Disclosure>
    </ListItem>
  );
}
