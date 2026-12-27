import { addDays, type IsoDate } from "@sinew/domain";
import { Button, Disclosure, SegmentedControl, Switch } from "@sinew/ui";
import { useState } from "react";
import type { CalendarInput } from "./calendar";
import type { CalendarFormat } from "./format";
import { buildIcs } from "./ics";
import styles from "./Calendar.module.css";

/** The compact UTC stamp of a moment: `20261112T080000Z`. */
const stampOf = (ms: number): string => new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/**
 * «Esporta in un file .ics»: the planned workouts and meals from today on, as a file made here and saved by the browser. Nothing is
 * sent anywhere, so it works offline; the file holds titles and days, never a measurement (see `ics.ts`).
 */
export function ExportIcs({ input, today, now, format }: { readonly input: CalendarInput; readonly today: IsoDate; readonly now: () => number; readonly format: CalendarFormat }) {
  const { t, tf } = format;
  const [include, setInclude] = useState({ workouts: true, meals: false });
  const [range, setRange] = useState<"30" | "90" | "all">("all");
  const [message, setMessage] = useState<string | null>(null);

  const download = (): void => {
    const ics = buildIcs(
      { workouts: input.workouts, plan: input.plan },
      { from: today, ...(range === "all" ? {} : { to: addDays(today, Number(range) - 1) }), include, stamp: stampOf(now()), mealsTitle: (n) => tf("ics.event.meals", { n: String(n) }) },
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
        <SegmentedControl
          label={t("ics.range")}
          options={[
            { value: "30", label: t("ics.range.30") },
            { value: "90", label: t("ics.range.90") },
            { value: "all", label: t("ics.range.all") },
          ]}
          value={range}
          onChange={setRange}
        />
        <Switch checked={include.workouts} onChange={(workouts) => setInclude({ ...include, workouts })}>
          {t("ics.workouts")}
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
