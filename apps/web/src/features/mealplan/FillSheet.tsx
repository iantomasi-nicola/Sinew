import { addDays } from "@sinew/domain";
import { ActionBar, Button, Callout, List, ListItem, Section, Sheet, Switch } from "@sinew/ui";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { proposeFill } from "./fill";
import { addItems, mondayOf } from "./mealplan";
import styles from "./MealPlan.module.css";

/**
 * «Fill the gaps»: the empty meals of the day or the week, filled with what the person usually had in that meal. It is a PROPOSAL, entry
 * by entry: every entry can be left out, nothing is written until the filled button, and the whole is one undoable step.
 */
export function FillSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place, today } = controls;
  const { t, fmt } = format;
  const navigate = useNavigate();
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const days = useMemo(() => (place.view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(mondayOf(place.date), i)) : [place.date]), [place.view, place.date]);
  const { ctx } = controls;
  const proposal = useMemo(() => proposeFill(days, data, today, () => ctx.newId()), [days, data, today, ctx]);
  const close = (): void => void navigate(controls.closeHref);
  const scope = place.view === "week" ? fill(t("mp.weekOf"), { from: fmt.day(days[0] ?? place.date), to: fmt.day(days[days.length - 1] ?? place.date) }) : format.dayLabel(place.date);

  if (!proposal.ok) {
    return (
      <Sheet title={t("fill.title")} subtitle={scope} closeLabel={t("mp.close")} onClose={close}>
        <p className={styles["error"]} role="alert">
          {fill(t("mp.failed"), { reason: proposal.error })}
        </p>
      </Sheet>
    );
  }
  const { entries, unfilled, basis } = proposal.value;
  const chosen = entries.filter((e) => !left.has(e.id));
  const name = (ref: (typeof entries)[number]["ref"]): string => {
    if (ref.kind === "free") return ref.free.label ?? t("treat.name");
    return (ref.kind === "food" ? data.foods.get(ref.foodId)?.name : data.recipes.get(ref.recipeId)?.name) ?? t("mp.unknownFood");
  };

  const apply = async (): Promise<void> => {
    const done = await controls.perform({ kind: "fill", count: chosen.length }, (items) => addItems(items, chosen), fill(t("fill.done"), { count: String(chosen.length) }));
    if (done) close();
    else setError(t("add.need"));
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
            <Button disabled={chosen.length === 0} onClick={() => void apply()}>
              {fill(t("fill.apply"), { count: String(chosen.length) })}
            </Button>
          }
        />
      }
    >
      <p className={styles["muted"]}>{t("fill.lead")}</p>
      {basis === 0 && <Callout>{t("fill.noHabits")}</Callout>}
      {basis > 0 && entries.length === 0 && <Callout>{t("fill.nothing")}</Callout>}
      {entries.length > 0 && (
        <Section flush title={t("fill.entries")} meta={fill(t("fill.count"), { chosen: String(chosen.length), total: String(entries.length) })}>
          <List label={t("fill.entries")}>
            {entries.map((entry) => (
              <ListItem
                key={entry.id}
                title={name(entry.ref)}
                description={`${format.meal({ day: entry.day, slot: entry.slot }, true)} · ${format.quantity(entry.ref)}`}
                action={
                  <Switch
                    checked={!left.has(entry.id)}
                    onChange={(selected) =>
                      setLeft((current) => {
                        const next = new Set(current);
                        if (selected) next.delete(entry.id);
                        else next.add(entry.id);
                        return next;
                      })
                    }
                  >
                    <span className={styles["srOnly"]}>{`${format.meal({ day: entry.day, slot: entry.slot }, true)}: ${name(entry.ref)}`}</span>
                  </Switch>
                }
              />
            ))}
          </List>
        </Section>
      )}
      {unfilled.length > 0 && basis > 0 && (
        <p className={styles["muted"]}>
          {t("fill.unfilled")} {unfilled.map((u) => format.meal(u, true)).join(", ")}
        </p>
      )}
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
