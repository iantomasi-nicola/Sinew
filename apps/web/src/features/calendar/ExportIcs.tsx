import type { IsoDate } from "@sinew/domain";
import { Button, Disclosure, Switch } from "@sinew/ui";
import { useState } from "react";
import type { CalendarInput } from "./calendar";
import type { CalendarFormat } from "./format";
import { buildIcs } from "./ics";
import styles from "./Calendar.module.css";

/** The compact UTC stamp of a moment: `20261112T080000Z`. */
const stampOf = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/**
 * «Esporta in un file .ics»: the planned workouts, races and meals from today on, as a file made here and saved by the browser. Nothing is
 * sent anywhere, so it works offline; the file holds titles and days, never a measurement (see `ics.ts`).
 */
export function ExportIcs({ input, today, now, format }: { readonly input: CalendarInput; readonly today: IsoDate; readonly now: () => number; readonly format: CalendarFormat }) {
  const { t, tf } = format;
  const [include, setInclude] = useState({ workouts: true, races: true, meals: false });
  const [message, setMessage] = useState<string | null>(null);

  const download = (): void => {
    const ics = buildIcs(
      { workouts: input.workouts, races: input.races, plan: input.plan },
      { from: today, include, stamp: stampOf(now()), mealsTitle: (n) => tf("ics.event.meals", { n: String(n) }), raceTitle: (name) => tf("ics.event.race", { name }) },
    );
    if (ics.events === 0) {
      setMessage(t("ics.nothing"));
      return;
    }
    const url = URL.createObjectURL(new Blob([ics.text], { type: "text/calendar;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `sinew-${today}.ics`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    setMessage(tf("ics.done", { n: String(ics.events) }));
  };

  return (
    <Disclosure title={t("ics.title")}>
      <div className={styles["summary"]}>
        <p className={styles["nothing"]}>{t("ics.lead")}</p>
        <Switch checked={include.workouts} onChange={(workouts) => setInclude({ ...include, workouts })}>
          {t("ics.workouts")}
        </Switch>
        <Switch checked={include.races} onChange={(races) => setInclude({ ...include, races })}>
          {t("ics.races")}
        </Switch>
        <Switch checked={include.meals} onChange={(meals) => setInclude({ ...include, meals })}>
          {t("ics.meals")}
        </Switch>
        <div className={styles["gestures"]}>
          <Button variant="tonal" onClick={download}>
            {t("ics.download")}
          </Button>
        </div>
        <p className={styles["nothing"]} role="status">
          {message}
        </p>
      </div>
    </Disclosure>
  );
}
