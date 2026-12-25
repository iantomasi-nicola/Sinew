import { BODY_SITES, type BodyMeasurement, type BodySite, type IsoDate } from "@sinew/domain";
import { Button, Card, DayStrip, ErrorState, Field, PageHeader, Skeleton, Snackbar } from "@sinew/ui";
import { useMemo, useState } from "react";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCollection } from "../../../data/useCollection";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { fill, formatNumber, formatShortDay, formatSigned, parseDecimal, todayIso } from "../../checkin/format";
import { useMealFormat } from "../../mealplan/format";
import { MEALPLAN_CORE } from "../../mealplan/messages-core";
import { BODY_MEASUREMENTS, saveMeasures, undoMeasures, type Saved } from "./actions";
import styles from "./Measures.module.css";
import { MEASURES_MESSAGES } from "./messages";
import { dayEntries, readMeasurements, siteSummaries } from "./model";

/** `/progress/measures` — tape circumferences by site for a day (centimetres), and the latest value and change of each site. */
export function Measures() {
  return <WithRuntime>{(runtime) => <Data runtime={runtime} />}</WithRuntime>;
}

function Data({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(MEASURES_MESSAGES);
  const state = useCollection(runtime, BODY_MEASUREMENTS);
  const read = useMemo(() => (state.status === "ready" ? readMeasurements(state.records) : null), [state]);
  if (state.status === "failed") return <ErrorState title={t("bm.failed")}>{t("bm.failedBody")}</ErrorState>;
  if (read === null) return <Skeleton height="12rem" />;
  return <Screen runtime={runtime} items={read.items} rejected={read.rejected} />;
}

interface Notice {
  readonly text: string;
  readonly error?: boolean;
  readonly saved?: Saved;
}

function Screen({ runtime, items, rejected }: { readonly runtime: AppRuntime; readonly items: readonly BodyMeasurement[]; readonly rejected: number }) {
  const t = useCatalog(MEASURES_MESSAGES);
  const { locale } = useLocale();
  const { dayStrip } = useMealFormat(MEALPLAN_CORE);
  const today = todayIso(runtime.data.ctx.now());
  const [day, setDay] = useState<IsoDate>(today);
  const [draft, setDraft] = useState<Readonly<Partial<Record<BodySite, string>>>>({});
  const [invalid, setInvalid] = useState<ReadonlySet<BodySite>>(new Set());
  const [notice, setNotice] = useState<Notice | null>(null);
  const summaries = useMemo(() => siteSummaries(items), [items]);
  const saved = useMemo(() => dayEntries(items, day), [items, day]);
  const any = summaries.some((s) => s.latest !== null);
  const siteName = (site: BodySite): string => t(`bm.site.${site}`);
  const num = (value: number): string => formatNumber(value, locale, 1);

  const changeDay = (next: IsoDate): void => {
    setDay(next);
    setDraft({});
    setInvalid(new Set());
  };

  const submit = async (event: React.FormEvent): Promise<void> => {
    event.preventDefault();
    const values = new Map<BodySite, number>();
    const bad = new Set<BodySite>();
    for (const site of BODY_SITES) {
      const text = draft[site];
      if (text === undefined || text.trim() === "") continue;
      const value = parseDecimal(text);
      if (value === null || value <= 0 || value > 300) bad.add(site);
      else values.set(site, value);
    }
    setInvalid(bad);
    if (bad.size > 0) return;
    if (values.size === 0) return setNotice({ text: t("bm.nothing"), error: true });
    const done = await saveMeasures(runtime, day, values, saved);
    if (!done.ok) return setNotice({ text: t(done.error === "invalid" ? "bm.invalid" : "bm.writeFailed"), error: true });
    setDraft({});
    setNotice({ text: t(values.size === 1 ? "bm.savedOne" : "bm.saved"), saved: done.value });
  };

  const undo = async (): Promise<void> => {
    const target = notice?.saved;
    if (target === undefined) return;
    setNotice({ text: t((await undoMeasures(runtime, target)) ? "bm.undone" : "bm.writeFailed") });
  };

  return (
    <>
      <PageHeader back={<BackLink to="/progress">{t("bm.back")}</BackLink>} title={t("bm.title")} subtitle={t("bm.lead")} />
      <div className={styles["layout"]}>
        <div className={styles["column"]}>
          <DayStrip label={t("bm.day")} anchor={day} value={day} onChange={changeDay} format={dayStrip} max={today} />
          <Card>
            <form className={styles["form"]} aria-label={t("bm.form")} onSubmit={(e) => void submit(e)} noValidate>
              <div className={styles["fields"]}>
                {BODY_SITES.map((site) => {
                  const here = saved.get(site);
                  return (
                    <Field
                      key={site}
                      label={`${siteName(site)} (${t("bm.unit")})`}
                      inputMode="decimal"
                      autoComplete="off"
                      placeholder={here === undefined ? "" : num(here.value)}
                      value={draft[site] ?? ""}
                      onChange={(e) => setDraft({ ...draft, [site]: e.target.value })}
                      {...(invalid.has(site) ? { error: t("bm.invalid") } : {})}
                    />
                  );
                })}
              </div>
              <div className={styles["actions"]}>
                <Button type="submit" variant="filled">
                  {t("bm.save")}
                </Button>
              </div>
            </form>
          </Card>
        </div>
        <div className={styles["column"]}>
          <Card>
            <div className={styles["form"]}>
              <div>
                <p className={styles["heading"]}>{t("bm.history")}</p>
                <p className={styles["note"]}>{t("bm.historyLead")}</p>
              </div>
              {!any ? (
                <p className={styles["note"]}>{t("bm.historyEmpty")}</p>
              ) : (
                <ul className={styles["rows"]} aria-label={t("bm.history")}>
                  {summaries.filter((s) => s.latest !== null).map((s) => (
                    <li key={s.site} className={styles["row"]}>
                      <span className={styles["site"]}>{siteName(s.site)}</span>
                      <span className={styles["value"]}>{s.latest === null ? "" : `${num(s.latest.value)} ${t("bm.unit")}`}</span>
                      <p className={styles["detail"]}>
                        {s.previous === null || s.deltaCm === null ? t("bm.firstOnly") : fill(t("bm.since"), { delta: formatSigned(s.deltaCm, locale, 1), day: formatShortDay(s.previous.day, locale) })}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Card>
          {rejected > 0 && <p className={styles["note"]}>{fill(t("bm.rejected"), { count: rejected })}</p>}
        </div>
      </div>
      {notice !== null && (
        <Snackbar
          {...(notice.error === true ? { error: true } : {})}
          {...(notice.saved === undefined ? {} : { action: <Button variant="text" onClick={() => void undo()}>{t("bm.undo")}</Button> })}
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}
