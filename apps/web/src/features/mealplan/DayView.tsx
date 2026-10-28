import { buttonClassName, Card, Chip, EmptyState, List, ListItem, Section, Split } from "@sinew/ui";
import { Link } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { Deltas } from "./Deltas";
import { buildDay, type Line } from "./mealplan";
import styles from "./MealPlan.module.css";
import { TARGET_KEYS } from "./targets";

/** One day: the meals with their foods and quantities, and a panel that sets what is planned against what was eaten and the limits. */
export function DayView({ controls }: { readonly controls: Controls }) {
  const { format, data, targets, place } = controls;
  const { t } = format;
  const model = buildDay(place.date, data, targets);

  const summary = (
    <Card aria-label={t("mp.planned")}>
      <table className={styles["summary"]}>
        <thead>
          <tr>
            <th scope="col">
              <span className={styles["srOnly"]}>{format.dayLabel(place.date)}</span>
            </th>
            <th scope="col">{t("mp.planned")}</th>
            <th scope="col">{t("mp.eaten")}</th>
          </tr>
        </thead>
        <tbody>
          {TARGET_KEYS.map((key) => (
            <tr key={key}>
              <th scope="row">{t(`n.${key}`)}</th>
              <td>
                {format.figure(model.planned[key])} <span className={styles["unit"]}>{format.unit(key)}</span>
              </td>
              <td>
                {model.consumed === null ? <span className={styles["muted"]}>{t("mp.notLogged")}</span> : <>{format.figure(model.consumed[key])} <span className={styles["unit"]}>{format.unit(key)}</span></>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Deltas model={model} format={format} />
      <Link className={buttonClassName("tonal")} to={controls.href({ sheet: "day" })}>
        {t("mp.dayActions")}
      </Link>
    </Card>
  );

  return (
    <Split aside={summary}>
      {model.items === 0 && <EmptyState title={t("mp.emptyDay")}>{t("mp.emptyDayBody")}</EmptyState>}
      {model.slots.map((slot) => (
        <Section
          key={slot.slot}
          title={format.slot(slot.slot)}
          meta={slot.totals.kcal === null ? undefined : `${format.figure(slot.totals.kcal)} ${format.unit("kcal")}`}
          action={
            <Link className={buttonClassName("text")} to={controls.href({ sheet: "add", slot: slot.slot })} aria-label={fill(t("mp.addTo"), { slot: format.slot(slot.slot) })}>
              {t("mp.add")}
            </Link>
          }
        >
          {slot.lines.length === 0 ? (
            <p className={styles["muted"]}>{t("mp.emptySlot")}</p>
          ) : (
            <List label={format.slot(slot.slot)}>
              {slot.lines.map((line) => (
                <LineRow key={line.item.id} line={line} controls={controls} />
              ))}
            </List>
          )}
        </Section>
      ))}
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
  return (
    <ListItem
      muted={line.problem !== null}
      title={
        <Link to={controls.href({ sheet: "item", item: line.item.id })}>
          {line.name === "" ? t("mp.unknownFood") : line.name}
        </Link>
      }
      description={
        <>
          {format.quantity(line.ref)}
          {macros.length > 0 && ` · ${macros.join(" · ")}`}
          {line.item.locked === true && ` · ${t("mp.locked")}`}
        </>
      }
      value={line.kcal === null ? "?" : `${format.fmt.number(Math.round(line.kcal))} kcal`}
      action={
        <Chip selected={line.eaten} onToggle={() => void controls.toggleEaten(line)}>
          {line.eaten ? t("eat.marked") : t("eat.mark")}
        </Chip>
      }
    />
  );
}
