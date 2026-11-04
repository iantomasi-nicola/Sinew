import { addDays } from "@sinew/domain";
import { ActionBar, Button, Chip } from "@sinew/ui";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { fill } from "../pantry/format";
import { CloseLink } from "./CloseLink";
import type { Controls } from "./controls";
import { proposeFill } from "./fill";
import { addItems, mondayOf } from "./mealplan";
import styles from "./MealPlan.module.css";

/**
 * «Fill the gaps»: the empty meals of the day or the week, filled with what the person usually had in that meal. It is a PROPOSAL, entry
 * by entry: every entry can be left out, nothing is written until «Add», and the whole is one undoable step.
 */
export function FillSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place, today } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string | null>(null);
  const days = useMemo(() => (place.view === "week" ? Array.from({ length: 7 }, (_, i) => addDays(mondayOf(place.date), i)) : [place.date]), [place.view, place.date]);
  const { ctx } = controls;
  const proposal = useMemo(() => proposeFill(days, data, today, () => ctx.newId()), [days, data, today, ctx]);

  if (!proposal.ok) return <p className={styles["error"]} role="alert">{fill(t("mp.failed"), { reason: proposal.error })}</p>;
  const { entries, unfilled, basis } = proposal.value;
  const chosen = entries.filter((e) => !left.has(e.id));
  const name = (ref: (typeof entries)[number]["ref"]): string => (ref.kind === "food" ? data.foods.get(ref.foodId)?.name : data.recipes.get(ref.recipeId)?.name) ?? t("mp.unknownFood");

  const apply = async (): Promise<void> => {
    const done = await controls.perform({ kind: "fill", count: chosen.length }, (items) => addItems(items, chosen), fill(t("fill.done"), { count: String(chosen.length) }));
    if (done) void navigate(controls.closeHref);
    else setError(t("add.need"));
  };

  return (
    <div className={styles["form"]} role="group" aria-label={t("fill.title")}>
      <h2 className={styles["formTitle"]}>{t("fill.title")}</h2>
      <p className={styles["muted"]}>{t("fill.lead")}</p>
      {basis === 0 && <p className={styles["muted"]}>{t("fill.noHabits")}</p>}
      {basis > 0 && entries.length === 0 && <p className={styles["muted"]}>{t("fill.nothing")}</p>}
      {entries.length > 0 && (
        <div className={styles["choices"]} role="group" aria-label={t("fill.entries")}>
          {entries.map((entry) => (
            <Chip
              key={entry.id}
              selected={!left.has(entry.id)}
              onToggle={(selected) =>
                setLeft((current) => {
                  const next = new Set(current);
                  if (selected) next.delete(entry.id);
                  else next.add(entry.id);
                  return next;
                })
              }
            >
              {`${format.meal({ day: entry.day, slot: entry.slot }, true)}: ${name(entry.ref)} · ${format.quantity(entry.ref)}`}
            </Chip>
          ))}
        </div>
      )}
      {unfilled.length > 0 && basis > 0 && (
        <p className={styles["muted"]}>
          {t("fill.unfilled")} {unfilled.map((u) => format.meal(u, true)).join(", ")}
        </p>
      )}
      <ActionBar
        tertiary={<CloseLink controls={controls} />}
        primary={
          <Button disabled={chosen.length === 0} onClick={() => void apply()}>
            {fill(t("fill.apply"), { count: String(chosen.length) })}
          </Button>
        }
      />
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
