import { GEAR_KINDS, gearUsage, type Activity, type Gear, type GearKind } from "@sinew/domain";
import { DateField, ActionBar, Button, ConfirmAction, EmptyState, ErrorState, Field, List, ListItem, Metric, MetricGrid, PageHeader, Section, SegmentedControl, Skeleton } from "@sinew/ui";
import { useDateFieldFormat } from "../../i18n/datefield";
import { useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import { todayIso } from "../checkin/format";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { todayIso } from "../checkin/format";
import { deleteGear, saveGear, unlinkUse } from "./actions";
import { useGearData } from "./data";
import { fill, useGearFormat } from "./format";
import styles from "./Gear.module.css";
import { GEAR_MESSAGES, type GearKey } from "./messages";

/** `/gear/new` and `/gear/:id` — the form of one gear, with its use and its linked sessions when it exists. */
export function GearForm() {
  const { id } = useParams();
  const t = useCatalog(GEAR_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/gear">{t("as.back")}</BackLink>} title={id === undefined ? t("gf.titleNew") : t("gf.titleEdit")} />
      <WithRuntime>{(runtime) => <Loaded runtime={runtime} id={id ?? null} />}</WithRuntime>
    </>
  );
}

function Loaded({ runtime, id }: { readonly runtime: AppRuntime; readonly id: string | null }) {
  const f = useGearFormat();
  const data = useGearData(runtime);
  if (data.status === "loading") return <Skeleton height="14rem" />;
  if (data.status === "failed") return <ErrorState title={f.t("gr.failed")} />;
  const gear = id === null ? null : (data.gear.find((g) => g.id === id) ?? null);
  if (id !== null && gear === null) return <EmptyState title={f.t("gf.notFound")} />;
  return <Form runtime={runtime} gear={gear} uses={data.uses} activities={data.activities} />;
}

const parseNumber = (raw: string): number | undefined | null => {
  const text = raw.trim().replace(",", ".");
  if (text === "") return undefined;
  const v = Number(text);
  return Number.isFinite(v) ? v : null;
};

function Form({ runtime, gear, uses, activities }: { readonly runtime: AppRuntime; readonly gear: Gear | null; readonly uses: readonly import("@sinew/domain").GearUse[]; readonly activities: readonly Activity[] }) {
  const f = useGearFormat();
  const navigate = useNavigate();
  const ctx = runtime.data.ctx;
  const [name, setName] = useState(gear?.name ?? "");
  const [kind, setKind] = useState<GearKind>(gear?.kind ?? "shoes");
  const [sports, setSports] = useState(gear?.sports.join(", ") ?? "");
  const [startKm, setStartKm] = useState(gear === null || gear.startMeters === 0 ? "" : String(gear.startMeters / 1000));
  const [startHours, setStartHours] = useState(gear === null || gear.startSeconds === 0 ? "" : String(gear.startSeconds / 3600));
  const [since, setSince] = useState(gear?.since ?? "");
  const dateFormat = useDateFieldFormat();
  const [limitKm, setLimitKm] = useState(gear?.limitMeters === undefined ? "" : String(gear.limitMeters / 1000));
  const [limitHours, setLimitHours] = useState(gear?.limitSeconds === undefined ? "" : String(gear.limitSeconds / 3600));
  const [note, setNote] = useState(gear?.note ?? "");
  const [error, setError] = useState<string | null>(null);

  const build = (retiredOn: string | undefined | null) => {
    const numbers = { sk: parseNumber(startKm), sh: parseNumber(startHours), lk: parseNumber(limitKm), lh: parseNumber(limitHours) };
    if (numbers.sk === null) return { error: f.t("gf.error.invalid-start-meters") };
    if (numbers.sh === null) return { error: f.t("gf.error.invalid-start-seconds") };
    if (numbers.lk === null || numbers.lh === null) return { error: f.t("gf.error.invalid-limit") };
    return {
      input: {
        id: gear?.id ?? ctx.newId(),
        name,
        kind,
        sports: sports.split(/[,\n]/).map((s) => s.trim()).filter((s) => s !== ""),
        ...(numbers.sk === undefined ? {} : { startMeters: numbers.sk * 1000 }),
        ...(numbers.sh === undefined ? {} : { startSeconds: numbers.sh * 3600 }),
        ...(since === "" ? {} : { since }),
        ...(retiredOn === undefined || retiredOn === null ? {} : { retiredOn }),
        ...(numbers.lk === undefined ? {} : { limitMeters: numbers.lk * 1000 }),
        ...(numbers.lh === undefined ? {} : { limitSeconds: numbers.lh * 3600 }),
        ...(note.trim() === "" ? {} : { note }),
      },
    };
  };

  const persist = async (retiredOn: string | undefined | null, then: "stay" | "leave"): Promise<void> => {
    const built = build(retiredOn);
    if (built.input === undefined) return setError(built.error ?? f.t("gr.failedWrite"));
    const saved = await saveGear(ctx, built.input);
    if (!saved.ok) return setError(GEAR_ERRORS.has(saved.error) ? f.t(`gf.error.${saved.error}` as GearKey) : f.t("gr.failedWrite"));
    setError(null);
    if (then === "leave") void navigate("/gear");
  };
  const submit = (event: FormEvent): void => {
    event.preventDefault();
    void persist(gear?.retiredOn, "leave");
  };
  const today = todayIso(ctx.now());

  const usage = gear === null ? null : gearUsage(gear, uses, activities);
  const linked = gear === null ? [] : activities.filter((a) => uses.some((u) => u.gearId === gear.id && u.activityId === a.id));

  return (
    <div className={styles["stack"]}>
      {usage !== null && (
        <MetricGrid>
          <Metric label={f.t("gf.used")} value={f.km(usage.meters)} unit={f.t("gr.unit.km")} />
          <Metric label={f.t("gf.time")} value={f.hours(usage.seconds)} unit={f.t("gr.unit.h")} />
          <Metric label={f.t("gf.count")} value={String(usage.sessions)} />
        </MetricGrid>
      )}
      {usage !== null && usage.withoutDistance > 0 && <p className={styles["note"]}>{fill(f.t("gf.withoutDistance"), { count: String(usage.withoutDistance) })}</p>}
      <form className={styles["form"]} onSubmit={submit}>
        <Field label={f.t("gf.name")} value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required />
        <SegmentedControl label={f.t("gf.kind")} value={kind} onChange={setKind} options={GEAR_KINDS.map((k) => ({ value: k, label: f.t(`gr.kind.${k}` as GearKey) }))} />
        <Field label={f.t("gf.sports")} hint={f.t("gf.sportsHint")} value={sports} onChange={(e) => setSports(e.target.value)} autoCapitalize="none" />
        <Field label={f.t("gf.startKm")} hint={f.t("gf.startKmHint")} value={startKm} onChange={(e) => setStartKm(e.target.value)} inputMode="decimal" />
        <Field label={f.t("gf.startHours")} value={startHours} onChange={(e) => setStartHours(e.target.value)} inputMode="decimal" />
        <DateField label={f.t("gf.since")} format={dateFormat} today={today} max={today} value={since} onChange={setSince} />
        <Field label={f.t("gf.limitKm")} hint={f.t("gf.limitKmHint")} value={limitKm} onChange={(e) => setLimitKm(e.target.value)} inputMode="decimal" />
        <Field label={f.t("gf.limitHours")} value={limitHours} onChange={(e) => setLimitHours(e.target.value)} inputMode="decimal" />
        <Field label={f.t("gf.note")} value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
        {error !== null && <p className={styles["problem"]} role="alert">{error}</p>}
        <ActionBar
          primary={<Button type="submit">{f.t("gf.save")}</Button>}
          tertiary={<Button variant="text" onClick={() => void navigate("/gear")}>{f.t("gf.cancel")}</Button>}
          {...(gear === null ? {} : { secondary: <Button variant="tonal" onClick={() => void persist(gear.retiredOn === undefined ? today : null, "leave")}>{gear.retiredOn === undefined ? f.t("gf.retire") : f.t("gf.reactivate")}</Button> })}
        />
      </form>
      {gear !== null && (
        <>
          <Section title={f.t("gf.sessions")}>
            {linked.length === 0 ? (
              <p className={styles["note"]}>{f.t("gf.noneLinked")}</p>
            ) : (
              <List label={f.t("gf.sessions")}>
                {linked.slice(0, 20).map((a) => (
                  <ListItem
                    key={a.id}
                    title={`${f.day(a.day)}${a.distanceMeters === undefined ? "" : ` · ${f.km(a.distanceMeters)} ${f.t("gr.unit.km")}`}`}
                    description={a.sport}
                    action={<Button variant="text" aria-label={fill(f.t("gf.unlinkAria"), { day: f.day(a.day) })} onClick={() => void unlinkUse(ctx, a.id, gear.id)}>{f.t("gf.unlink")}</Button>}
                  />
                ))}
              </List>
            )}
          </Section>
          <ConfirmAction label={f.t("gf.delete")} prompt={fill(f.t("gf.deletePrompt"), { name: gear.name })} confirmLabel={f.t("gf.deleteConfirm")} cancelLabel={f.t("gf.cancel")} onConfirm={() => void deleteGear(ctx, gear.id, uses).then(() => navigate("/gear"))} />
        </>
      )}
    </div>
  );
}

const GEAR_ERRORS: ReadonlySet<string> = new Set(["invalid-name", "invalid-start-meters", "invalid-start-seconds", "invalid-limit", "invalid-day", "retired-before-start", "invalid-sport", "invalid-note"]);
