import { List, ListItem, Sheet } from "@sinew/ui";
import { Link, useNavigate } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";

/**
 * «Pranzo»: what can be done with one meal beyond adding to it, each with its name (a glyph alone says nothing). Copy puts the meal on the
 * clipboard; paste adds the clipboard here. Both close the sheet, and the snackbar of the plan says what happened.
 */
export function MealSheet({ controls }: { readonly controls: Controls }) {
  const { format, place, clip } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const close = (): void => void navigate(controls.closeHref);
  if (place.slot === null) return null;
  const meal = { day: place.date, slot: place.slot };
  const name = format.meal(meal, true);
  return (
    <Sheet title={format.slot(place.slot)} subtitle={format.dayLabel(place.date)} closeLabel={t("mp.close")} onClose={close}>
      <List label={name}>
        <ListItem
          title={
            <button
              type="button"
              onClick={() => {
                controls.copyMeal(meal);
                close();
              }}
            >
              {fill(t("clip.copy"), { meal: name })}
            </button>
          }
        />
        <ListItem
          title={
            <button
              type="button"
              disabled={clip === null}
              onClick={() => {
                void controls.pasteMeal(meal);
                close();
              }}
            >
              {fill(t("clip.paste"), { meal: name })}
            </button>
          }
          description={clip === null ? t("clip.none") : undefined}
        />
        <ListItem title={<Link to={controls.href({ sheet: "day", date: place.date, slot: place.slot })}>{t("meal.swap")}</Link>} />
        <ListItem title={<Link to={controls.href({ sheet: "recurring", date: place.date, slot: place.slot })}>{t("rec.make")}</Link>} description={t("rec.makeHint")} />
        <ListItem
          title={
            <button
              type="button"
              onClick={() => {
                void controls.clearMeal(meal);
                close();
              }}
            >
              {fill(t("clear.meal"), { meal: name })}
            </button>
          }
          description={t("clear.mealHint")}
        />
      </List>
    </Sheet>
  );
}
