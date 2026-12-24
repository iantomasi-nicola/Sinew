import { activityFromData, personalRecordFromData, plannedWorkoutFromData, putRecord, raceGoalFromData, raceGoalToData, removeRecord } from "@sinew/data";
import { createRaceGoal, err, isIsoDate, ok, type IsoDate, type RaceGoal, type Result } from "@sinew/domain";
import { Button, buttonClassName, Card, Disclosure, EmptyState, ErrorState, Field, Facts, List, ListItem, Metric, PageHeader, ProvenanceBadge, ActionBar, Section, SegmentedControl, Sheet, Skeleton, Snackbar } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, useFormat } from "../pantry/format";
import { Problems } from "../pantry/Problems";
import type { Problem } from "../pantry/kitchen";
import { readRows } from "../pantry/read";
import { useToday } from "../pantry/useKitchen";
import { clock, parseNumber } from "../training/editor";
import { TrainingTabs } from "../training/TrainingTabs";
import { useTrainingFormat } from "../training/format";
import shared from "../training/Training.module.css";
import { RACE_MESSAGES, type RaceKey } from "./messages";
import { countdown, forecastRace, meanPace, parseClock, planLeft, raceSplits, recentEfforts, type PaceMode } from "./race";
import styles from "./Race.module.css";
import { dateTimeFormat, numberFormat } from "../../i18n/intl";

/** `/training/race` — race preparation: the race goal, the countdown, the finishing-time forecast, the pace table and what the plan still holds. */
export function Race() {
  return <WithRuntime>{(runtime) => <RaceScreen runtime={runtime} />}</WithRuntime>;
}

const COLLECTION = "race_goals";

async function saveRace(runtime: AppRuntime, race: RaceGoal): Promise<Result<true, string>> {
  const written = await putRecord(runtime.data.ctx, { collection: COLLECTION, id: race.id }, raceGoalToData(race));
  return written.ok ? ok(true) : err("reason" in written.error ? (written.error.reason ?? written.error.code) : written.error.code);
}

async function removeRace(runtime: AppRuntime, id: string): Promise<Result<true, string>> {
  const removed = await removeRecord(runtime.data.ctx, { collection: COLLECTION, id });
  return removed.ok || removed.error.code === "not-found" ? ok(true) : err(removed.error.code);
}

type Notice = { readonly text: string; readonly undo?: () => void };

function RaceScreen({ runtime }: { readonly runtime: AppRuntime }) {
  const format = useTrainingFormat();
  const fmt = useFormat();
  const t = useCatalog(RACE_MESSAGES);
  const { locale } = useLocale();
  const today = useToday(runtime);
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [notice, setNotice] = useState<Notice | null>(null);
  const races = useCollection(runtime, COLLECTION);
  const plan = useCollection(runtime, "planned_workouts");
  const activities = useCollection(runtime, "activities");
  const records = useCollection(runtime, "personal_records");

  const read = useMemo(() => {
    if (races.status !== "ready" || plan.status !== "ready" || activities.status !== "ready" || records.status !== "ready") return null;
    const r = readRows(COLLECTION, races.records, raceGoalFromData);
    const p = readRows("planned_workouts", plan.records, plannedWorkoutFromData);
    const a = readRows("activities", activities.records, activityFromData);
    const pr = readRows("personal_records", records.records, personalRecordFromData);
    return {
      races: [...r.items].sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : x.id.localeCompare(y.id))),
      plan: p.items,
      activities: a.items,
      records: pr.items,
      unreadable: [...r.unreadable, ...p.unreadable, ...a.unreadable, ...pr.unreadable],
    };
  }, [races, plan, activities, records]);

  const failed = [races, plan, activities, records].find((s) => s.status === "failed");
  if (failed?.status === "failed") return <ErrorState title={format.fmt.t("loading.failed")}>{fill(format.fmt.t("loading.failedBody"), { message: failed.message })}</ErrorState>;
  if (read === null) return <Skeleton />;

  const tf = (key: RaceKey, values: Readonly<Record<string, string>>): string => fill(t(key), values);
  const plural = (base: "cd.days" | "cd.weeks", count: number): string => tf(count === 1 ? `${base}.one` : `${base}.other`, { count: String(count) });
  const bcp = locale === "it" ? "it-IT" : "en-GB";
  const km = (meters: number): string => `${numberFormat(bcp, { maximumFractionDigits: 4 }).format(meters / 1000)} km`;
  const weekday = (day: IsoDate): string => dateTimeFormat(bcp, { weekday: "long", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
  const say = (text: string, undo?: () => void): void => setNotice({ text, ...(undo === undefined ? {} : { undo }) });

  const upcoming = read.races.filter((r) => r.day >= today);
  const wanted = params.get("race");
  const selected = read.races.find((r) => r.id === wanted) ?? upcoming[0] ?? read.races[read.races.length - 1] ?? null;
  const sheet = params.get("sheet");
  const problems: Problem[] = read.unreadable.map((row) => ({ kind: "unreadable", row }));

  const remove = async (race: RaceGoal): Promise<void> => {
    const removed = await removeRace(runtime, race.id);
    if (!removed.ok) return say(tf("failed", { reason: removed.error }));
    say(t("removed"), () => void saveRace(runtime, race));
  };

  return (
    <>
      <PageHeader
        title={t("title")}
        subtitle={t("lead")}
        {...(selected === null
          ? {}
          : {
              action: (
                <Link className={buttonClassName("filled")} to="/training/race?sheet=add">
                  {t("add")}
                </Link>
              ),
            })}
      />
      <TrainingTabs current="race" format={format} />
      {(sheet === "add" || (sheet === "edit" && selected !== null)) && (
        <RaceForm
          key={sheet === "edit" ? selected?.id : "new"}
          existing={sheet === "edit" ? selected : null}
          today={today}
          t={t}
          newId={runtime.data.ctx.newId}
          onSave={async (race) => {
            const written = await saveRace(runtime, race);
            if (!written.ok) return tf("failed", { reason: written.error });
            void navigate(`/training/race?race=${race.id}`, { replace: true });
            say(t("saved"));
            return null;
          }}
        />
      )}
      {selected === null ? (
        <EmptyState
          title={t("empty")}
          action={
            <Link className={buttonClassName("filled")} to="/training/race?sheet=add">
              {t("add")}
            </Link>
          }
        >
          {t("emptyBody")}
        </EmptyState>
      ) : (
        <Selected
          race={selected}
          others={read.races.filter((r) => r.id !== selected.id)}
          today={today}
          read={read}
          t={t}
          tf={tf}
          plural={plural}
          km={km}
          weekday={weekday}
          fmt={fmt}
          mode={params.get("pace") === "negative" ? "negative" : "even"}
          onRemove={() => void remove(selected)}
        />
      )}
      <Problems problems={problems} foods={new Map()} />
      {notice !== null && (
        <Snackbar
          action={
            notice.undo === undefined ? undefined : (
              <Button
                variant="text"
                onClick={() => {
                  notice.undo?.();
                  setNotice(null);
                }}
              >
                {t("undo")}
              </Button>
            )
          }
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}

type Read = {
  readonly plan: Parameters<typeof planLeft>[0];
  readonly activities: Parameters<typeof recentEfforts>[0];
  readonly records: Parameters<typeof recentEfforts>[1];
};

interface SelectedProps {
  readonly race: RaceGoal;
  readonly others: readonly RaceGoal[];
  readonly today: IsoDate;
  readonly read: Read;
  readonly t: (key: RaceKey) => string;
  readonly tf: (key: RaceKey, values: Readonly<Record<string, string>>) => string;
  readonly plural: (base: "cd.days" | "cd.weeks", count: number) => string;
  readonly km: (meters: number) => string;
  readonly weekday: (day: IsoDate) => string;
  readonly fmt: ReturnType<typeof useFormat>;
  readonly mode: PaceMode;
  readonly onRemove: () => void;
}

function Selected({ race, others, today, read, t, tf, plural, km, weekday, fmt, mode, onRemove }: SelectedProps) {
  const navigate = useNavigate();
  const down = countdown(race, today);
  const efforts = useMemo(() => recentEfforts(read.activities, read.records, today), [read.activities, read.records, today]);
  const forecast = useMemo(() => forecastRace(race.distanceMeters, efforts), [race.distanceMeters, efforts]);
  const left = planLeft(read.plan, today, race.day);
  const base = race.targetSeconds ?? (forecast.status === "ready" ? forecast.seconds : null);
  const splits = base === null ? null : raceSplits(race.distanceMeters, base, mode);
  const outside = race.targetSeconds !== undefined && forecast.status === "ready" && (race.targetSeconds < forecast.lowSeconds || race.targetSeconds > forecast.highSeconds);
  const effortLabel = (e: { origin: "activity" | "record"; distanceMeters: number; timeSeconds: number; day: IsoDate }): string =>
    tf("fc.effortLine", { distance: km(e.distanceMeters), time: clock(e.timeSeconds), day: fmt.day(e.day) });

  return (
    <>
      <Section
        title={race.name}
        description={tf("cd.on", { day: `${weekday(race.day)} ${fmt.day(race.day)}`, distance: km(race.distanceMeters) })}
      >
        <Card>
          <div role="group" aria-label={t("cd.title")}>
            {down.phase === "upcoming" && <Metric label={t("cd.title")} value={plural("cd.days", down.days)} note={down.weeks > 0 ? plural("cd.weeks", down.weeks) : undefined} size="display" />}
            {down.phase === "today" && <Metric label={t("cd.title")} value={t("cd.today")} note={t("cd.todayNote")} size="display" />}
            {down.phase === "past" && <Metric label={t("cd.title")} value={t("cd.past")} note={tf("cd.pastNote", { count: String(-down.days) })} size="display" />}
          </div>
          <ActionBar
            secondary={
              <Link className={buttonClassName("tonal")} to={`/training/race?race=${race.id}&sheet=edit`}>
                {t("edit")}
              </Link>
            }
            destructive={
              <Button variant="danger" aria-label={tf("removeLabel", { name: race.name })} onClick={onRemove}>
                {t("remove")}
              </Button>
            }
          />
        </Card>
        {others.length > 0 && (
          <nav className={styles["others"]} aria-label={t("others")}>
            {others.map((o) => (
              <Link key={o.id} className={buttonClassName("text")} to={`/training/race?race=${o.id}`}>
                {o.name} · {fmt.day(o.day)}
              </Link>
            ))}
          </nav>
        )}
      </Section>

      <Section title={t("fc.title")}>
        {forecast.status === "ready" && (
          <>
            <Metric
              value={clock(forecast.seconds)}
              note={
                <>
                  <ProvenanceBadge provenance={forecast.provenance} label={t("fc.estimated")} /> {tf("fc.range", { low: clock(forecast.lowSeconds), high: clock(forecast.highSeconds) })}
                </>
              }
              size="display"
            />
            <p className={shared["note"]}>{tf("fc.basis", { effort: effortLabel(forecast.basis), asOf: fmt.day(forecast.asOf) })}</p>
            <p className={shared["note"]}>{t("fc.caution")}</p>
            {outside && <p className={shared["note"]}>{t("fc.outsideBand")}</p>}
            <Disclosure title={t("fc.efforts")} meta={String(forecast.efforts.length)}>
              <List label={t("fc.efforts")}>
                {forecast.efforts.map((e) => (
                  <ListItem key={`${e.origin}-${e.id}`} title={effortLabel(e)} description={e.id === forecast.basis.id ? `${t(`fc.origin.${e.origin}`)} · ${t("fc.usedFor")}` : t(`fc.origin.${e.origin}`)} />
                ))}
              </List>
            </Disclosure>
          </>
        )}
        {forecast.status === "insufficient" && (
          <EmptyState
            title={t("fc.none")}
            action={
              <>
                <Link className={buttonClassName("filled")} to="/training/records?sheet=add">
                  {t("fc.recordTest")}
                </Link>
                <Link className={buttonClassName("tonal")} to="/training/log">
                  {t("fc.openLog")}
                </Link>
              </>
            }
          >
            {t("fc.noneBody")}
          </EmptyState>
        )}
        {forecast.status === "beyond-half-marathon" && <EmptyState title={t("fc.beyond")}>{t("fc.beyondBody")}</EmptyState>}
        {forecast.status === "too-short" && <EmptyState title={t("fc.short")}>{t("fc.shortBody")}</EmptyState>}
      </Section>

      <Section title={t("pace.title")}>
        {splits === null || base === null ? (
          <p className={shared["note"]}>{t("pace.none")}</p>
        ) : (
          <>
            <div className={shared["segment"]}>
              <SegmentedControl
                label={t("pace.mode")}
                value={mode}
                options={[
                  { value: "even", label: t("pace.even") },
                  { value: "negative", label: t("pace.negative") },
                ]}
                onChange={(value) => void navigate(`/training/race?race=${race.id}${value === "negative" ? "&pace=negative" : ""}`, { replace: true })}
              />
            </div>
            <Facts
              items={[
                { label: t("pace.mean"), value: tf("pace.line", { pace: clock(meanPace(race.distanceMeters, base)) }) },
                ...(race.targetSeconds === undefined ? [] : [{ label: t("f.target"), value: clock(base) }]),
              ]}
            />
            <p className={shared["note"]}>{race.targetSeconds === undefined ? t("pace.forForecast") : t("pace.forTarget")}</p>
            {mode === "negative" && <p className={shared["note"]}>{t("pace.modeNote")}</p>}
            <List label={t("pace.table")}>
              {splits.map((s) => {
                const length = s.toMeters - s.fromMeters;
                return (
                  <ListItem
                    key={s.index}
                    title={length < 1000 ? tf("pace.partial", { meters: String(Math.round(length)) }) : tf("pace.km", { n: String(s.index) })}
                    {...(mode === "even" ? {} : { description: tf("pace.cumulative", { time: clock(s.cumulativeSeconds) }) })}
                    value={mode === "even" ? clock(s.cumulativeSeconds) : tf("pace.line", { pace: clock(s.paceSecondsPerKm) })}
                  />
                );
              })}
            </List>
          </>
        )}
      </Section>

      <Section title={t("plan.title")}>
        {down.phase === "past" ? (
          <p className={shared["note"]}>{t("plan.past")}</p>
        ) : left.workouts === 0 ? (
          <p className={shared["note"]}>{t("plan.none")}</p>
        ) : (
          <>
            <p className={styles["planLine"]}>{tf("plan.count", { count: String(left.workouts), running: String(left.running) })}</p>
            {left.knownSeconds > 0 && <p className={shared["note"]}>{tf(left.unknownDuration > 0 ? "plan.timeAtLeast" : "plan.time", { time: format(left.knownSeconds) })}</p>}
            {left.unknownDuration > 0 && <p className={shared["note"]}>{tf("plan.unknown", { count: String(left.unknownDuration) })}</p>}
          </>
        )}
        <Link className={buttonClassName("tonal")} to="/training">
          {t("plan.open")}
        </Link>
      </Section>
    </>
  );
}

/** «6 h 05» / «45 min» for the planned time. */
function format(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h > 0 ? `${String(h)} h ${String(m).padStart(2, "0")}` : `${String(m)} min`;
}

const PRESETS = [
  { id: "5", meters: 5000, label: "f.d5" },
  { id: "10", meters: 10000, label: "f.d10" },
  { id: "21", meters: 21097.5, label: "f.d21" },
  { id: "42", meters: 42195, label: "f.d42" },
] as const;

function presetOf(meters: number | undefined): string {
  return PRESETS.find((p) => p.meters === meters)?.id ?? (meters === undefined ? "10" : "other");
}

interface FormProps {
  readonly existing: RaceGoal | null;
  readonly today: IsoDate;
  readonly t: (key: RaceKey) => string;
  readonly newId: () => string;
  /** Resolves to an error text, or `null` when saved. */
  readonly onSave: (race: RaceGoal) => Promise<string | null>;
}

function RaceForm({ existing, today, t, newId, onSave }: FormProps) {
  const [name, setName] = useState(existing?.name ?? "");
  const [day, setDay] = useState<string>(existing?.day ?? "");
  const [preset, setPreset] = useState(presetOf(existing?.distanceMeters));
  const [custom, setCustom] = useState(existing !== null && presetOf(existing.distanceMeters) === "other" ? String(existing.distanceMeters / 1000).replace(".", ",") : "");
  const [target, setTarget] = useState(existing?.targetSeconds === undefined ? "" : clock(existing.targetSeconds));
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const back = existing === null ? "/training/race" : `/training/race?race=${existing.id}`;

  const submit = async (): Promise<void> => {
    if (name.trim() === "") return setError(t("f.badName"));
    if (!isIsoDate(day)) return setError(t("f.badDay"));
    const meters = preset === "other" ? ((n) => (n === null ? null : Math.round(n * 1000)))(parseNumber(custom)) : (PRESETS.find((p) => p.id === preset)?.meters ?? null);
    if (meters === null) return setError(t("f.badDistance"));
    const seconds = target.trim() === "" ? undefined : parseClock(target);
    if (seconds === null) return setError(t("f.badTarget"));
    const made = createRaceGoal({ id: existing?.id ?? newId(), name, day, distanceMeters: meters, ...(seconds === undefined ? {} : { targetSeconds: seconds }) });
    if (!made.ok) return setError(made.error === "invalid-distance" ? t("f.badDistance") : made.error === "invalid-target" ? t("f.badTarget") : made.error === "invalid-day" ? t("f.badDay") : t("f.badName"));
    const failure = await onSave(made.value);
    if (failure !== null) setError(failure);
  };

  return (
    <Sheet
      title={existing === null ? t("f.add") : t("f.edit")}
      closeLabel={t("f.close")}
      onClose={() => void navigate(back)}
      actions={<ActionBar primary={<Button onClick={() => void submit()}>{t("f.save")}</Button>} />}
    >
      <div className={shared["form"]}>
        <Field label={t("f.name")} value={name} onChange={(event) => setName(event.target.value)} />
        <div className={shared["pair"]}>
          <Field label={t("f.day")} type="date" value={day} min={existing === null ? today : undefined} onChange={(event) => setDay(event.target.value)} />
          <Field label={t("f.target")} value={target} hint={t("f.targetHint")} placeholder="45:00" onChange={(event) => setTarget(event.target.value)} />
        </div>
        <label className={shared["selectRow"]}>
          {t("f.distance")}
          <select className={shared["select"]} value={preset} onChange={(event) => setPreset(event.target.value)}>
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {t(p.label)}
              </option>
            ))}
            <option value="other">{t("f.dOther")}</option>
          </select>
        </label>
        {preset === "other" && <Field label={t("f.custom")} value={custom} inputMode="decimal" hint={t("f.customHint")} onChange={(event) => setCustom(event.target.value)} />}
        {error !== null && (
          <p className={shared["error"]} role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
