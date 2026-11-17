import type { IsoDate } from "@sinew/domain";
import { buttonClassName, List, ListItem, Section } from "@sinew/ui";
import { Link } from "react-router";
import { Chevron } from "../../components/Chevron";
import { useTrainingFormat } from "../training/format";
import { checkinDue, type DayMarks } from "./calendar";
import type { CalendarFormat } from "./format";
import { AddGlyph, CheckGlyph, MealGlyph, RaceGlyph, SkipGlyph, WorkoutGlyph } from "./Glyphs";
import styles from "./Calendar.module.css";

/** Where each gesture of a day leads: the screens that own the data. The calendar never edits anything itself. */
const links = {
  meals: (day: IsoDate): string => `/meals?date=${day}`,
  training: (day: IsoDate): string => `/training?date=${day}`,
  workout: (day: IsoDate, id: string): string => `/training?date=${day}&sheet=workout&id=${id}`,
  race: (id: string): string => `/training/race?race=${id}`,
  entry: (kind: "session" | "activity", id: string): string => `/training/log/${kind}/${id}`,
  checkin: "/checkin",
  /** The check-in form opened on that day. */
  checkinOn: (day: IsoDate): string => `/checkin?date=${day}`,
} as const;

/** What a day holds and the gestures that go with it: the content of the sheet on a phone and of the side panel on a desktop. */
export function DaySummary({ marks, format, today, shiftHref }: { readonly marks: DayMarks; readonly format: CalendarFormat; readonly today: IsoDate; readonly shiftHref: string }) {
  const { t, tf } = format;
  const training = useTrainingFormat();
  const { day, meals, workouts } = marks;
  const due = checkinDue(marks, today);
  const empty = meals.state === "none" && workouts.state === "none" && marks.races.length === 0 && !marks.skipped && !marks.checkedIn && !due;
  const canShift = workouts.planned.length > 0 || meals.planned > 0;

  const mealLine = ((): string => {
    if (meals.state === "planned") return tf("sheet.plannedLine", { n: String(meals.planned) });
    if (meals.state === "logged") return tf("sheet.loggedLine", { n: String(meals.extra) });
    const base = tf("sheet.eatenLine", { eaten: String(meals.eaten), planned: String(meals.planned) });
    return meals.extra > 0 ? `${base}, ${tf("sheet.extraLine", { n: String(meals.extra) })}` : base;
  })();

  return (
    <div className={styles["summary"]}>
      {empty && <p className={styles["nothing"]}>{t("sheet.nothing")}</p>}

      {meals.state !== "none" && (
        <Section title={t("sheet.meals")}>
          <List>
            <ListItem leading={<MealGlyph state={meals.state} />} title={<Link to={links.meals(day)}>{t("sheet.openPlan")}</Link>} description={mealLine} action={<Chevron />} />
          </List>
        </Section>
      )}

      {(workouts.planned.length > 0 || workouts.done.length > 0) && (
        <Section title={t("sheet.workouts")}>
          <List>
            {workouts.pairs.map(({ planned: w, done }) => {
              const state = done !== null ? "done" : day < today ? "missed" : "planned";
              return (
                <ListItem
                  key={w.id}
                  leading={<WorkoutGlyph state={state} />}
                  title={<Link to={links.workout(day, w.id)}>{w.title}</Link>}
                  description={[t(`sheet.workoutLine.${state}`), training.sport(w.sport), w.startTime === undefined ? null : tf("sheet.at", { time: w.startTime })].filter((x) => x !== null).join(" · ")}
                  action={<Chevron />}
                />
              );
            })}
            {workouts.done.map((e) => (
              <ListItem
                key={`${e.kind}-${e.id}`}
                leading={<WorkoutGlyph state="done" />}
                title={<Link to={links.entry(e.kind, e.id)}>{e.kind === "session" ? (e.title ?? t("sheet.doneSession")) : training.sport(e.sport)}</Link>}
                description={`${t(workouts.extra.includes(e) ? "sheet.workoutLine.extra" : "sheet.workoutLine.done")} · ${training.duration(e.seconds)}`}
                action={<Chevron />}
              />
            ))}
          </List>
        </Section>
      )}

      {marks.races.length > 0 && (
        <Section title={t("sheet.races")}>
          <List>
            {marks.races.map((race) => (
              <ListItem
                key={race.id}
                leading={<RaceGlyph />}
                title={<Link to={links.race(race.id)}>{race.name}</Link>}
                description={tf("sheet.raceLine", { distance: training.fmt.number(race.distanceMeters / 1000, 2) })}
                action={<Chevron />}
              />
            ))}
          </List>
        </Section>
      )}

      {(marks.skipped || marks.checkedIn || due) && (
        <Section title={t("sheet.checkin")}>
          <List>
            {marks.skipped && <ListItem leading={<SkipGlyph />} title={<Link to={links.checkin}>{t("sheet.openCheckin")}</Link>} description={t("sheet.skipped")} action={<Chevron />} />}
            {marks.checkedIn && <ListItem leading={<CheckGlyph />} title={<Link to={links.checkinOn(day)}>{t("sheet.openCheckin")}</Link>} description={t("sheet.checkinDone")} action={<Chevron />} />}
            {due && <ListItem leading={<AddGlyph />} title={<Link to={links.checkinOn(day)}>{t("sheet.addCheckin")}</Link>} description={t("sheet.checkinDue")} action={<Chevron />} />}
          </List>
        </Section>
      )}

      <div className={styles["gestures"]}>
        {canShift && (
          <Link className={buttonClassName("tonal")} to={shiftHref} replace>
            {t("sheet.shift")}
          </Link>
        )}
        {meals.state === "none" && (
          <Link className={buttonClassName("tonal")} to={links.meals(day)}>
            {t("sheet.planMeals")}
          </Link>
        )}
        {workouts.planned.length === 0 && (
          <Link className={buttonClassName("tonal")} to={links.training(day)}>
            {t(workouts.done.length === 0 ? "sheet.planTraining" : "sheet.openTraining")}
          </Link>
        )}
      </div>
    </div>
  );
}
