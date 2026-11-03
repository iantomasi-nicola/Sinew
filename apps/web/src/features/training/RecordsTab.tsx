import { bestBySubject, createPersonalRecord, isIsoDate, RECORD_KINDS, type IsoDate, type PersonalRecord, type RecordKind, type SubjectRecords } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Card, Disclosure, EmptyState, Field, List, ListItem, ProvenanceBadge, Section } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import type { AppRuntime } from "../../data/types";
import { fill } from "../pantry/format";
import { removeFrom, saveRecord } from "./actions";
import { clock, parseClock, parseNumber } from "./editor";
import type { TrainingFormat } from "./format";
import type { Notice } from "./Records";
import { isTimeKind, UNIT_OF } from "./records";
import shared from "./Training.module.css";

/** A record's value as the person reads it: «12 reps», «60 kg», «4:30», «5 km». */
export function valueText(record: PersonalRecord, format: TrainingFormat): string {
  switch (record.unit) {
    case "reps":
      return `${format.fmt.number(record.value, 0)} ${format.t("log.reps")}`;
    case "kg":
      return `${format.fmt.number(record.value, 2)} kg`;
    case "s":
      return record.kind === "best-time" ? clock(record.value) : format.duration(record.value);
    case "m":
      return format.distance(record.value);
  }
}

export function RecordsTab({
  runtime,
  records,
  today,
  format,
  params,
  say,
}: {
  readonly runtime: AppRuntime;
  readonly records: readonly PersonalRecord[];
  readonly today: IsoDate;
  readonly format: TrainingFormat;
  readonly params: URLSearchParams;
  readonly say: (notice: Notice) => void;
}) {
  const { t, tf } = format;
  const ctx = runtime.data.ctx;
  const groups = bestBySubject(records);
  const adding = params.get("sheet") === "add";

  const remove = async (record: PersonalRecord): Promise<void> => {
    const removed = await removeFrom(ctx, "personal_records", record.id);
    if (!removed.ok) return say({ text: fill(t("failed"), { reason: removed.error }) });
    say({ text: fill(t("rec.removed"), { subject: record.subject }), undo: () => void saveRecord(ctx, record) });
  };

  return (
    <>
      {adding ? (
        <AddRecord runtime={runtime} today={today} format={format} say={say} />
      ) : (
        <div className={shared["actionRow"]}>
          <Link className={buttonClassName("filled")} to="/training/records?sheet=add">
            {t("rec.add")}
          </Link>
        </div>
      )}
      {groups.length === 0 ? (
        <EmptyState title={t("rec.empty")}>{t("rec.emptyBody")}</EmptyState>
      ) : (
        <Section title={t("rec.title")} meta={String(groups.length)} description={t("rec.measuredNote")}>
          <List label={t("rec.title")}>
            {groups.map((group) => (
              <GroupRow key={`${group.subject}|${group.kind}`} group={group} format={format} onRemove={(r) => void remove(r)} tf={tf} />
            ))}
          </List>
        </Section>
      )}
    </>
  );
}

function GroupRow({ group, format, onRemove, tf }: { readonly group: SubjectRecords; readonly format: TrainingFormat; readonly onRemove: (record: PersonalRecord) => void; readonly tf: TrainingFormat["tf"] }) {
  const { t } = format;
  const current = group.current;
  const origin = current.activityId === undefined ? null : <Link to={`/training/log/activity/${current.activityId}`}>{t("rec.fromSession")}</Link>;
  return (
    <ListItem
      title={group.subject}
      description={
        <>
          {[t(`rec.kind.${group.kind}`), format.fmt.day(current.day), current.context].filter((x): x is string => x !== undefined && x !== "").join(" · ")}
          {origin !== null && <> · {origin}</>}
        </>
      }
      value={valueText(current, format)}
      valueNote={<ProvenanceBadge provenance="measured" label={t("p.measured")} />}
      action={
        <Button variant="text" aria-label={tf("rec.removeLabel", { subject: group.subject })} onClick={() => onRemove(current)}>
          {t("rec.remove")}
        </Button>
      }
    >
      {group.history.length > 1 && (
        <Disclosure title={t("rec.history")} meta={String(group.history.length)}>
          <ul className={shared["history"]}>
            {[...group.history].reverse().map((r) => (
              <li key={r.id}>
                {format.fmt.day(r.day)}: {valueText(r, format)}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
    </ListItem>
  );
}

function AddRecord({ runtime, today, format, say }: { readonly runtime: AppRuntime; readonly today: IsoDate; readonly format: TrainingFormat; readonly say: (notice: Notice) => void }) {
  const { t } = format;
  const navigate = useNavigate();
  const ctx = runtime.data.ctx;
  const [kind, setKind] = useState<RecordKind>("max-reps");
  const [subject, setSubject] = useState("");
  const [value, setValue] = useState("");
  const [day, setDay] = useState<string>(today);
  const [context, setContext] = useState("");
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    if (subject.trim() === "") return setError(t("rec.badSubject"));
    const parsed = isTimeKind(kind) ? parseClock(value) : parseNumber(value);
    if (parsed === null || parsed <= 0) return setError(t(isTimeKind(kind) ? "rec.badTime" : "rec.badValue"));
    if (!isIsoDate(day)) return setError(t("e.badDay"));
    const made = createPersonalRecord({ id: ctx.newId(), kind, subject, value: parsed, unit: UNIT_OF[kind], day, ...(context.trim() === "" ? {} : { context: context.trim() }) });
    if (!made.ok) return setError(t("rec.badAll"));
    const written = await saveRecord(ctx, made.value);
    if (!written.ok) return setError(fill(t("failed"), { reason: written.error }));
    const record = made.value;
    void navigate("/training/records", { replace: true });
    say({ text: fill(t("rec.saved"), { subject: record.subject }), undo: () => void removeFrom(ctx, "personal_records", record.id) });
  };

  return (
    <Card level="container" className={shared["sheet"]} aria-label={t("rec.add")}>
      <div className={shared["form"]}>
        <h2 className={shared["formTitle"]}>{t("rec.add")}</h2>
        <label className={shared["selectRow"]}>
          {t("rec.kind")}
          <select className={shared["select"]} value={kind} onChange={(event) => setKind(RECORD_KINDS.find((k) => k === event.target.value) ?? "max-reps")}>
            {RECORD_KINDS.map((k) => (
              <option key={k} value={k}>
                {t(`rec.kind.${k}`)}
              </option>
            ))}
          </select>
        </label>
        <Field label={t("rec.subject")} value={subject} hint={t("rec.subjectHint")} onChange={(event) => setSubject(event.target.value)} />
        <div className={shared["pair"]}>
          <Field label={t(`rec.value.${kind}`)} value={value} inputMode={isTimeKind(kind) ? "text" : "decimal"} {...(isTimeKind(kind) ? { hint: t("s.lengthHint") } : {})} onChange={(event) => setValue(event.target.value)} />
          <Field label={t("f.day")} type="date" value={day} max={today} onChange={(event) => setDay(event.target.value)} />
        </div>
        <Field label={t("rec.context")} value={context} hint={t("log.optional")} onChange={(event) => setContext(event.target.value)} />
        <ActionBar
          secondary={
            <Link className={buttonClassName("tonal")} to="/training/records">
              {t("e.cancel")}
            </Link>
          }
          primary={<Button onClick={() => void save()}>{t("rec.save")}</Button>}
        />
        {error !== null && (
          <p className={shared["error"]} role="alert">
            {error}
          </p>
        )}
      </div>
    </Card>
  );
}
