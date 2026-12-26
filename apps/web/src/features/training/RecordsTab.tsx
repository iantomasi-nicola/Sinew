import { bestBySubject, createPersonalRecord, isIsoDate, RECORD_KINDS, type IsoDate, type PersonalRecord, type RecordKind, type SubjectRecords } from "@sinew/domain";
import { DateField, ActionBar, Badge, Button, buttonClassName, ConfirmAction, EmptyState, Facts, Field, List, ListItem, ProvenanceBadge, Section, Select, Sheet } from "@sinew/ui";
import { useDateFieldFormat } from "../../i18n/datefield";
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
  const { t } = format;
  const ctx = runtime.data.ctx;
  const navigate = useNavigate();
  const groups = bestBySubject(records);
  const adding = params.get("sheet") === "add";
  const sheet = params.get("sheet");
  const wanted = sheet === "record" || sheet === "record-edit" ? groups.find((g) => g.subject === params.get("subject") && g.kind === params.get("kind")) : undefined;

  const remove = async (record: PersonalRecord): Promise<void> => {
    const removed = await removeFrom(ctx, "personal_records", record.id);
    if (!removed.ok) return say({ text: fill(t("failed"), { reason: removed.error }) });
    void navigate("/training/records", { replace: true });
    say({
      text: fill(t("rec.removed"), { subject: record.subject }),
      undo: () => void saveRecord(ctx, record),
    });
  };

  return (
    <>
      {adding && <RecordForm runtime={runtime} today={today} format={format} say={say} />}
      {wanted !== undefined && sheet === "record-edit" && <RecordForm runtime={runtime} today={today} format={format} say={say} existing={wanted.current} />}
      {wanted !== undefined && sheet === "record" && <RecordSheet group={wanted} format={format} onRemove={(r) => void remove(r)} />}
      {groups.length === 0 ? (
        <EmptyState title={t("rec.empty")}>{t("rec.emptyBody")}</EmptyState>
      ) : (
        <Section title={t("rec.title")} meta={String(groups.length)} description={t("rec.measuredNote")}>
          <List label={t("rec.title")}>
            {groups.map((group) => (
              <GroupRow key={`${group.subject}|${group.kind}`} group={group} format={format} />
            ))}
          </List>
        </Section>
      )}
    </>
  );
}

/** The address of a record's sheet: the subject and kind name it (the same pair groups the history). */
function recordHref(group: SubjectRecords, sheet: "record" | "record-edit" = "record"): string {
  return `/training/records?${new URLSearchParams({ sheet, subject: group.subject, kind: group.kind }).toString()}`;
}

/** One row per subject: the title opens the record's sheet (the whole row is the target); the delete lives inside it. */
function GroupRow({ group, format }: { readonly group: SubjectRecords; readonly format: TrainingFormat }) {
  const { t } = format;
  const current = group.current;
  return (
    <ListItem
      title={<Link to={recordHref(group)}>{group.subject}</Link>}
      description={[t(`rec.kind.${group.kind}`), format.fmt.day(current.day), current.context].filter((x): x is string => x !== undefined && x !== "").join(" · ")}
      value={valueText(current, format)}
      valueNote={<ProvenanceBadge provenance="measured" label={t("p.measured")} />}
    />
  );
}

/** What a record is, every value it ever had, and its removal apart at the bottom. */
function RecordSheet({ group, format, onRemove }: { readonly group: SubjectRecords; readonly format: TrainingFormat; readonly onRemove: (record: PersonalRecord) => void }) {
  const { t, tf } = format;
  const navigate = useNavigate();
  const current = group.current;
  return (
    <Sheet title={group.subject} subtitle={t(`rec.kind.${group.kind}`)} meta={<Badge>{t("p.measured")}</Badge>} closeLabel={t("close")} onClose={() => void navigate("/training/records")}>
      <Section title={t("rec.current")}>
        <Facts
          layout="grid"
          items={[
            {
              label: t(`rec.value.${group.kind}`),
              value: valueText(current, format),
            },
            { label: t("rec.date"), value: format.fmt.day(current.day) },
            ...(current.context === undefined || current.context === "" ? [] : [{ label: t("rec.context"), value: current.context }]),
            ...(current.activityId === undefined
              ? []
              : [
                  {
                    label: t("rec.origin"),
                    value: <Link to={`/training/log/activity/${current.activityId}`}>{t("rec.fromSession")}</Link>,
                  },
                ]),
          ]}
        />
      </Section>
      {group.history.length > 1 && (
        <Section title={t("rec.history")} meta={String(group.history.length)}>
          <List label={t("rec.history")}>
            {[...group.history].reverse().map((r) => (
              <ListItem key={r.id} title={format.fmt.day(r.day)} value={valueText(r, format)} />
            ))}
          </List>
        </Section>
      )}
      <Section title={t("rec.edit")}>
        <Link className={buttonClassName("tonal")} to={recordHref(group, "record-edit")}>
          {t("rec.edit")}
        </Link>
      </Section>
      <Section title={t("rec.remove")}>
        <ConfirmAction label={t("rec.remove")} prompt={tf("rec.removePrompt", { subject: group.subject })} confirmLabel={t("rec.remove")} cancelLabel={t("sheet.keep")} onConfirm={() => onRemove(current)} />
      </Section>
    </Sheet>
  );
}

/**
 * One form for a new record and for correcting one: a correction keeps the kind and the subject (they name the record; changing them would be
 * a different record) and rewrites the value, the day and the note under the same id, with the old record as the undo.
 */
function RecordForm({ runtime, today, format, say, existing }: { readonly runtime: AppRuntime; readonly today: IsoDate; readonly format: TrainingFormat; readonly say: (notice: Notice) => void; readonly existing?: PersonalRecord }) {
  const { t } = format;
  const navigate = useNavigate();
  const ctx = runtime.data.ctx;
  const [kind, setKind] = useState<RecordKind>(existing?.kind ?? "max-reps");
  const [subject, setSubject] = useState(existing?.subject ?? "");
  const [value, setValue] = useState(existing === undefined ? "" : isTimeKind(existing.kind) ? clock(existing.value) : String(existing.value));
  const dateFormat = useDateFieldFormat();
  const [day, setDay] = useState<string>(existing?.day ?? today);
  const [context, setContext] = useState(existing?.context ?? "");
  const [error, setError] = useState<string | null>(null);

  const save = async (): Promise<void> => {
    if (subject.trim() === "") return setError(t("rec.badSubject"));
    const parsed = isTimeKind(kind) ? parseClock(value) : parseNumber(value);
    if (parsed === null || parsed <= 0) return setError(t(isTimeKind(kind) ? "rec.badTime" : "rec.badValue"));
    if (!isIsoDate(day)) return setError(t("e.badDay"));
    const made = createPersonalRecord({
      id: existing?.id ?? ctx.newId(),
      kind,
      subject,
      value: parsed,
      unit: UNIT_OF[kind],
      day,
      ...(context.trim() === "" ? {} : { context: context.trim() }),
      ...(existing?.activityId === undefined ? {} : { activityId: existing.activityId }),
    });
    if (!made.ok) return setError(t("rec.badAll"));
    const written = await saveRecord(ctx, made.value);
    if (!written.ok) return setError(fill(t("failed"), { reason: written.error }));
    const record = made.value;
    void navigate("/training/records", { replace: true });
    say({
      text: fill(t(existing === undefined ? "rec.saved" : "rec.updated"), {
        subject: record.subject,
      }),
      undo: () => void (existing === undefined ? removeFrom(ctx, "personal_records", record.id) : saveRecord(ctx, existing)),
    });
  };

  return (
    <Sheet
      title={existing === undefined ? t("rec.add") : existing.subject}
      {...(existing === undefined ? {} : { subtitle: t(`rec.kind.${existing.kind}`) })}
      closeLabel={t("close")}
      onClose={() => void navigate("/training/records")}
      actions={<ActionBar primary={<Button onClick={() => void save()}>{t("rec.save")}</Button>} />}
    >
      <div className={shared["sheetForm"]}>
        {existing === undefined && (
          <label className={shared["selectRow"]}>
            {t("rec.kind")}
            <Select value={kind} onChange={(event) => setKind(RECORD_KINDS.find((k) => k === event.target.value) ?? "max-reps")}>
              {RECORD_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`rec.kind.${k}`)}
                </option>
              ))}
            </Select>
          </label>
        )}
        {existing === undefined && <Field label={t("rec.subject")} value={subject} hint={t("rec.subjectHint")} onChange={(event) => setSubject(event.target.value)} />}
        <div className={shared["pair"]}>
          <Field label={t(`rec.value.${kind}`)} value={value} inputMode={isTimeKind(kind) ? "text" : "decimal"} {...(isTimeKind(kind) ? { hint: t("s.lengthHint") } : {})} onChange={(event) => setValue(event.target.value)} />
          <DateField label={t("f.day")} format={dateFormat} today={today} value={day} max={today} onChange={setDay} />
        </div>
        <Field label={t("rec.context")} value={context} hint={t("log.optional")} onChange={(event) => setContext(event.target.value)} />
        {error !== null && (
          <p className={shared["error"]} role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  );
}
