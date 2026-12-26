import { acceptSuggestion, dismissalOf, dismissedKeys, sessionRecordSuggestions, type PersonalRecord, type RecordDismissal, type RecordSuggestion, type WorkoutSession } from "@sinew/domain";
import { Button, List, ListItem, ProvenanceBadge, Section } from "@sinew/ui";
import { useMemo } from "react";
import type { AppRuntime } from "../../data/types";
import { todayOf } from "../pantry/kitchen";
import { fill } from "../pantry/format";
import { removeFrom, saveDismissal, saveRecord } from "./actions";
import type { TrainingFormat } from "./format";
import type { Notice } from "./Records";
import { valueText } from "./RecordsTab";

/** The records the finished live sessions beat. Proposals only: nothing is stored until the person says «Add», and «No» is remembered. */
export function RecordSuggestions({
  runtime,
  sessions,
  records,
  dismissed,
  format,
  say,
}: {
  readonly runtime: AppRuntime;
  readonly sessions: readonly WorkoutSession[];
  readonly records: readonly PersonalRecord[];
  readonly dismissed: readonly RecordDismissal[];
  readonly format: TrainingFormat;
  readonly say: (notice: Notice) => void;
}) {
  const { t, tf } = format;
  const ctx = runtime.data.ctx;
  const suggestions = useMemo<readonly RecordSuggestion[]>(() => {
    const found = sessionRecordSuggestions(
      sessions.map((session) => ({ session, day: todayOf(session.startedAtMs) })),
      records,
      dismissedKeys(dismissed),
    );
    // A first result is a reference to beat, not a record to announce: it is not proposed here.
    return found.ok ? found.value.filter((s) => !s.firstResult) : [];
  }, [sessions, records, dismissed]);
  if (suggestions.length === 0) return null;

  const add = async (suggestion: RecordSuggestion): Promise<void> => {
    const id = ctx.newId();
    const added = acceptSuggestion(records, suggestion, id);
    const record = added.ok ? added.value.find((r) => r.id === id) : undefined;
    if (record === undefined) return say({ text: fill(t("failed"), { reason: added.ok ? "record" : added.error }) });
    const saved = await saveRecord(ctx, record);
    if (!saved.ok) return say({ text: fill(t("failed"), { reason: saved.error }) });
    say({ text: fill(t("rec.saved"), { subject: record.subject }), undo: () => void removeFrom(ctx, "personal_records", record.id) });
  };

  const refuse = async (suggestion: RecordSuggestion): Promise<void> => {
    const made = dismissalOf(ctx.newId(), suggestion);
    if (!made.ok) return say({ text: fill(t("failed"), { reason: made.error }) });
    const written = await saveDismissal(ctx, made.value);
    if (!written.ok) return say({ text: fill(t("failed"), { reason: written.error }) });
    say({ text: t("rec.sugg.refused"), undo: () => void removeFrom(ctx, "record_dismissals", made.value.id) });
  };

  return (
    <Section title={t("rec.sugg.title")} meta={String(suggestions.length)} description={t("rec.sugg.note")}>
      <List label={t("rec.sugg.title")}>
        {suggestions.map((s) => {
          const record: PersonalRecord = { id: "suggestion", ...s.record };
          return (
            <ListItem
              key={`${s.record.subject}|${s.record.kind}|${String(s.record.value)}`}
              title={s.record.subject}
              description={tf("rec.sugg.beat", { kind: t(`rec.kind.${s.record.kind}`), day: format.fmt.day(s.record.day) })}
              value={valueText(record, format)}
              valueNote={<ProvenanceBadge provenance="measured" label={t("p.measured")} />}
              action={
                <>
                  <Button variant="tonal" onClick={() => void add(s)}>
                    {t("rec.sugg.add")}
                  </Button>
                  <Button variant="text" onClick={() => void refuse(s)}>
                    {t("rec.sugg.no")}
                  </Button>
                </>
              }
            />
          );
        })}
      </List>
    </Section>
  );
}
