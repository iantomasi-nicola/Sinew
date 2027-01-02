import type { MealLogEntry } from "@sinew/domain";
import { Button, List, ListItem } from "@sinew/ui";
import { fill } from "../pantry/format";
import { swipeOf } from "../gestures/swipeOf";
import { useMealFormat } from "../mealplan/format";
import type { OffPlanLine } from "../mealplan/mealplan";
import { MEALPLAN_MESSAGES } from "../mealplan/messages";

/**
 * What was eaten outside the plan today, in a short list with the same «Remove» (a tap or a swipe) as the plan's «Off the plan» section (SNW-3106).
 * A chunk of its own: it is read only on a day that has such an entry, and the list is closed until asked for.
 */
export function OffPlan({ lines, onTakeBack }: { readonly lines: readonly OffPlanLine[]; readonly onTakeBack: (entry: MealLogEntry) => void }) {
  const format = useMealFormat(MEALPLAN_MESSAGES);
  const { t } = format;
  return (
    <List plain label={t("other.section")}>
      {lines.map(({ entry, name, kcal }) => {
        const shown = name === "" ? t(entry.free === undefined ? "mp.unknownFood" : "other.freeKcal") : name;
        return (
          <ListItem
            key={entry.id}
            {...swipeOf("log.remove")}
            onSwipeAway={() => onTakeBack(entry)}
            title={shown}
            description={format.slot(entry.slot)}
            value={kcal === null ? "?" : `${format.fmt.number(Math.round(kcal))} kcal`}
            action={
              <Button variant="text" aria-label={fill(t("other.takeBackAria"), { name: shown })} onClick={() => onTakeBack(entry)}>
                {t("other.takeBack")}
              </Button>
            }
          />
        );
      })}
    </List>
  );
}
