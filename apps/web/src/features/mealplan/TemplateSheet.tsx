import { addDays, createWeekTemplate, err, ok, recurringFromTemplate, recurringIdsNeeded, weekToTemplate, type IsoDate, type WeekTemplate } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Callout, ConfirmAction, Facts, Field, List, ListItem, Section, SegmentedControl, Sheet, DayStrip } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { fill } from "../pantry/format";
import { renameTemplate, saveTemplate } from "./actions";
import type { Controls } from "./controls";
import { mondayOf } from "./mealplan";
import styles from "./MealPlan.module.css";
import { changesByDay, idsNeeded, MAX_WEEKS, planTemplateWeeks, templateDays, type TemplateMode } from "./templates";

/** How many weeks one application may reach: this one, the next two or the next four (a month). */
const WEEK_CHOICES = [1, 2, 4] as const;

/** One saved week: what it holds, how to apply it to a week (with a preview of what changes), its name, and its removal. */
export function TemplateSheet({ controls }: { readonly controls: Controls }) {
  const { format, place, templates } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const close = (): void => void navigate(controls.closeHref);
  const template = templates.list.find((candidate) => candidate.id === place.template);
  if (!templates.ready) return <Sheet title={t("tpl.title")} closeLabel={t("mp.close")} onClose={close}>{null}</Sheet>;
  if (template === undefined) {
    return (
      <Sheet title={t("tpl.title")} closeLabel={t("mp.close")} onClose={close}>
        <Callout>{t("tpl.missing")}</Callout>
        <Link className={buttonClassName("tonal")} to={controls.href({ sheet: "templates", template: null })}>
          {t("tpl.back")}
        </Link>
      </Sheet>
    );
  }
  return <Apply controls={controls} template={template} close={close} />;
}

function Apply({ controls, template, close }: { readonly controls: Controls; readonly template: WeekTemplate; readonly close: () => void }) {
  const { format, data, place, ctx } = controls;
  const { t, fmt } = format;
  const navigate = useNavigate();
  const emptyWeek = (week: IsoDate): boolean => !data.plan.some((item) => item.day >= week && item.day <= addDays(week, 6));
  const [target, setTarget] = useState<IsoDate>(place.date);
  // Merging is the safe default when the week already has meals; on an empty week both do the same, and replacing is the usual intent.
  const [mode, setMode] = useState<TemplateMode>(() => (emptyWeek(mondayOf(place.date)) ? "replace" : "add"));
  const [weeks, setWeeks] = useState(1);
  const [name, setName] = useState(template.name);
  const [renameError, setRenameError] = useState<string | null>(null);
  const monday = mondayOf(target);
  // Ids are fixed for the life of the sheet, so the preview and the applied result are the same plan.
  const ids = useMemo(() => Array.from({ length: idsNeeded(template) * MAX_WEEKS }, () => ctx.newId()), [template, ctx]);
  const eatenIds = useMemo(() => new Set(data.log.flatMap((entry) => (entry.plannedItemId === undefined ? [] : [entry.plannedItemId]))), [data.log]);
  const outcome = useMemo(() => planTemplateWeeks(template, data.plan, monday, weeks, eatenIds, mode, ids), [template, data.plan, monday, weeks, eatenIds, mode, ids]);
  const first = outcome.ok ? outcome.value.weeks[0] : undefined;
  const changes = first === undefined ? [] : changesByDay(first.outcome, monday);
  const byWeek = outcome.ok ? outcome.value.weeks.map((w) => ({ monday: w.monday, added: w.outcome.created.length, removed: w.outcome.removed.length })) : [];
  const day = fmt.day(monday);

  /** The meals of this week as recurring meals: they only propose, the plan is not touched. */
  const makeRecurring = async (): Promise<void> => {
    const rules = recurringFromTemplate(template, Array.from({ length: recurringIdsNeeded(template) }, () => ctx.newId()));
    if (!rules.ok) {
      controls.say(fill(t("mp.failed"), { reason: rules.error }), true);
      return;
    }
    for (const rule of rules.value) {
      if (!(await controls.saveRecurring(rule, fill(t("rec.madeFromTemplate"), { count: String(rules.value.length) })))) return;
    }
    void navigate(controls.href({ sheet: "recurring", template: null, slot: null, item: null, pick: null }), { replace: true });
  };

  const apply = async (): Promise<void> => {
    const done = await controls.perform(
      { kind: "template", name: template.name },
      (items) => {
        const result = planTemplateWeeks(template, items, monday, weeks, eatenIds, mode, ids);
        return result.ok ? ok(result.value.items) : err(result.error);
      },
      weeks === 1 ? fill(t("tpl.applied"), { name: template.name, day }) : fill(t("tpl.appliedWeeks"), { name: template.name, count: String(weeks), day }),
    );
    if (done) void navigate(controls.href({ date: monday, view: "week", sheet: null, slot: null, item: null, pick: null, template: null }), { replace: true });
  };

  const rename = async (): Promise<void> => {
    const renamed = await renameTemplate(ctx, template, name);
    if (!renamed.ok) {
      setRenameError(renamed.error === "invalid-name" ? t("tpl.nameNeed") : fill(t("mp.failed"), { reason: renamed.error }));
      return;
    }
    setRenameError(null);
    controls.say(fill(t("tpl.renamed"), { name: renamed.value.name }));
  };

  /** The week on screen becomes this template (same id and name): the previous entries come back with «Annulla». */
  const update = async (): Promise<void> => {
    const week = mondayOf(place.date);
    const made = weekToTemplate(data.plan, week, template.name, template.id);
    if (!made.ok) {
      controls.say(made.error === "empty-template" ? fill(t("tpl.saveEmpty"), { from: fmt.day(week), to: fmt.day(addDays(week, 6)) }) : fill(t("mp.failed"), { reason: made.error }), true);
      return;
    }
    // The sheet leaves with the write: a modal sheet covers the snackbar, and its «Annulla» must be within reach.
    if (await controls.updateTemplate(template, made.value)) void navigate(controls.href({ sheet: null, slot: null, item: null, pick: null, template: null }), { replace: true });
  };

  /** A copy under a new name, to change one of two similar weeks without redoing it. */
  const duplicate = async (): Promise<void> => {
    const copy = createWeekTemplate({ id: ctx.newId(), name: fill(t("tpl.copyName"), { name: template.name }).slice(0, 80), entries: template.entries });
    if (!copy.ok) {
      controls.say(fill(t("mp.failed"), { reason: copy.error }), true);
      return;
    }
    const written = await saveTemplate(ctx, copy.value);
    if (!written.ok) {
      controls.say(fill(t("mp.failed"), { reason: written.error }), true);
      return;
    }
    controls.say(fill(t("tpl.duplicated"), { name: copy.value.name }));
  };

  const primary = weeks === 1 ? fill(t(mode === "replace" ? "tpl.applyReplace" : "tpl.applyAdd"), { day }) : fill(t(mode === "replace" ? "tpl.applyReplaceWeeks" : "tpl.applyAddWeeks"), { count: String(weeks), day });
  const nothing = outcome.ok && byWeek.every((w) => w.added + w.removed === 0);
  return (
    <Sheet
      title={template.name}
      closeLabel={t("mp.close")}
      onClose={close}
      actions={
        <ActionBar
          label={template.name}
          primary={
            <Button disabled={!outcome.ok || nothing} onClick={() => void apply()}>
              {primary}
            </Button>
          }
        />
      }
    >
      <Section title={t("tpl.about")}>
        <Facts
          layout="grid"
          items={[
            { label: t("tpl.entries"), value: String(template.entries.length) },
            { label: t("tpl.days"), value: String(templateDays(template)) },
          ]}
        />
      </Section>
      <Section title={t("tpl.applyTo")}>
        <div className={styles["stack"]}>
          <DayStrip format={format.dayStrip} label={t("tpl.target")} anchor={place.date} value={target} onChange={setTarget} />
          <SegmentedControl
            layout="fill"
            label={t("tpl.mode")}
            value={mode}
            options={[
              { value: "replace", label: t("tpl.replace") },
              { value: "add", label: t("tpl.add") },
            ]}
            onChange={setMode}
          />
          <p className={styles["muted"]}>{t(mode === "replace" ? "tpl.replaceHint" : "tpl.addHint")}</p>
          <p className={styles["muted"]}>{t("tpl.weeksHint")}</p>
          <SegmentedControl<string>
            layout="fill"
            label={t("tpl.weeks")}
            value={String(weeks)}
            options={WEEK_CHOICES.map((n) => ({ value: String(n), label: String(n) }))}
            onChange={(n) => setWeeks(Number(n))}
          />
        </div>
      </Section>
      <Section title={t("tpl.preview")}>
        {!outcome.ok ? (
          <p className={styles["error"]} role="alert">
            {fill(t("mp.failed"), { reason: outcome.error })}
          </p>
        ) : (
          <div className={styles["stack"]}>
            {nothing ? (
              <Callout>{t("tpl.noChange")}</Callout>
            ) : (
              <List label={t("tpl.preview")}>
                {weeks === 1
                  ? changes.map((change) => <ListItem key={change.day} title={format.dayLabel(change.day)} description={fill(t("tpl.dayChange"), { added: String(change.added), removed: String(change.removed) })} />)
                  : byWeek.map((w) => <ListItem key={w.monday} title={fill(t("tpl.weekOf"), { day: fmt.day(w.monday) })} description={fill(t("tpl.dayChange"), { added: String(w.added), removed: String(w.removed) })} />)}
              </List>
            )}
            {outcome.value.skipped > 0 && <Callout>{fill(t("tpl.skipped"), { count: String(outcome.value.skipped) })}</Callout>}
          </div>
        )}
      </Section>
      <Section title={t("rec.title")}>
        <div className={styles["stack"]}>
          <p className={styles["muted"]}>{t("rec.fromTemplateHint")}</p>
          <Button variant="tonal" onClick={() => void makeRecurring()}>
            {t("rec.fromTemplate")}
          </Button>
        </div>
      </Section>
      <Section title={t("tpl.keep")}>
        <div className={styles["stack"]}>
          <p className={styles["muted"]}>{t("tpl.keepHint")}</p>
          <div className={styles["choices"]}>
            <Button variant="tonal" onClick={() => void update()}>
              {t("tpl.update")}
            </Button>
            <Button variant="tonal" onClick={() => void duplicate()}>
              {t("tpl.duplicate")}
            </Button>
          </div>
        </div>
      </Section>
      <Section title={t("tpl.rename")}>
        <Field
          label={t("tpl.rename")}
          value={name}
          maxLength={80}
          autoComplete="off"
          onChange={(event) => {
            setName(event.target.value);
            setRenameError(null);
          }}
          action={
            <Button variant="tonal" disabled={name.trim() === "" || name.trim() === template.name} onClick={() => void rename()}>
              {t("tpl.renameSave")}
            </Button>
          }
          {...(renameError === null ? {} : { error: renameError })}
        />
      </Section>
      <Section title={t("tpl.deleteSection")}>
        <ConfirmAction
          label={t("tpl.delete")}
          prompt={fill(t("tpl.deletePrompt"), { name: template.name })}
          confirmLabel={t("tpl.deleteConfirm")}
          cancelLabel={t("tpl.cancel")}
          onConfirm={() => void controls.deleteTemplate(template)}
        />
      </Section>
    </Sheet>
  );
}
