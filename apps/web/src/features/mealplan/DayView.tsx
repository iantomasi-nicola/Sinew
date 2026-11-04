import { Card, Chip, EmptyState, List, ListItem, Section, Split } from "@sinew/ui";
import { Link } from "react-router";
import { Icon } from "../../icons/Icon";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { Deltas } from "./Deltas";
import { MealClip } from "./MealClip";
import { LimitsInvite } from "./LimitsInvite";
import { buildDay, type Line } from "./mealplan";
import styles from "./MealPlan.module.css";
import { QuietLink } from "./QuietLink";
import { TARGET_KEYS } from "./targets";

/** One day: the meals with their foods and quantities, and a panel that sets what is planned against what was eaten and the limits. */
export function DayView({ controls }: { readonly controls: Controls }) {
  const { format, data, targets, place } = controls;
  const { t } = format;
  const model = buildDay(place.date, data, targets);

  const eaten = model.consumed;
  const summary = (
    <Card aria-label={t("mp.planned")}>
      <table className={styles["summary"]}>
        <thead>
          <tr>
            <th scope="col">
              <span className={styles["srOnly"]}>{format.dayLabel(place.date)}</span>
            </th>
            <th scope="col">{t("mp.planned")}</th>
            {eaten !== null && <th scope="col">{t("mp.eaten")}</th>}
          </tr>
        </thead>
        <tbody>
          {TARGET_KEYS.map((key) => (
            <tr key={key}>
              <th scope="row">{t(`n.${key}`)}</th>
              <td>
                {format.figure(model.planned[key])} <span className={styles["unit"]}>{format.unit(key)}</span>
              </td>
              {eaten !== null && (
                <td>
                  {format.figure(eaten[key])} <span className={styles["unit"]}>{format.unit(key)}</span>
                </td>
              )}
            </tr>
          ))}
          {model.cost !== null && (
            <tr>
              <th scope="row">{t("mp.cost")}</th>
              <td>{format.cost(model.cost)}</td>
              {eaten !== null && <td />}
            </tr>
          )}
        </tbody>
      </table>
      {/* Nothing eaten yet is said once, not in a column of four «not logged». */}
      {eaten === null && model.items > 0 && (
        <p className={styles["muted"]}>
          {t("mp.eaten")}: <span>{t("mp.notLogged")}</span>
        </p>
      )}
      <Deltas model={model} format={format} />
      {!controls.limitsSet && place.sheet !== "targets" && <LimitsInvite controls={controls} nested />}
    </Card>
  );

  return (
    <Split aside={summary}>
      {model.items === 0 && <EmptyState title={t("mp.emptyDay")}>{t("mp.emptyDayBody")}</EmptyState>}
      {model.slots.map((slot) => {
        const addLabel = fill(t("mp.addTo"), { slot: format.slot(slot.slot) });
        const addHref = controls.href({ sheet: "add", slot: slot.slot });
        return (
          <div key={slot.slot} className={styles["slotGroup"]}>
            <Section
              title={format.slot(slot.slot)}
              // One entry already says its kcal on its row; the meal's total is for two or more.
              meta={slot.totals.kcal === null || slot.lines.length < 2 ? undefined : `${format.figure(slot.totals.kcal)} ${format.unit("kcal")}${slot.cost === null ? "" : ` · ${format.cost(slot.cost)}`}`}
              action={
                <>
                  <MealClip controls={controls} place={{ day: place.date, slot: slot.slot }} reveal={false} />
                  {slot.lines.length > 0 && <QuietLink reveal icon="plus" label={addLabel} to={addHref} />}
                </>
              }
            >
              {slot.lines.length === 0 ? (
                <Link className={styles["emptyAdd"]} to={addHref} aria-label={addLabel}>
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
          {line.cost !== null && ` · ${format.cost(line.cost)}`}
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
