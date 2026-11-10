import { addDays, weekToTemplate } from "@sinew/domain";
import { ActionBar, Button, Callout, Field, List, ListItem, Section, Sheet } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { fill } from "../pantry/format";
import { saveTemplate } from "./actions";
import type { Controls } from "./controls";
import { mondayOf } from "./mealplan";
import { templateDays } from "./templates";
import styles from "./MealPlan.module.css";

/**
 * «Modelli di settimana»: save the week on screen under a name, and the list of saved weeks (each opens its own sheet to apply, rename or
 * delete). A template keeps meals and quantities only: no dates, no locks, nothing about what was eaten.
 */
export function TemplatesSheet({ controls }: { readonly controls: Controls }) {
  const { format, data, place, templates, ctx } = controls;
  const { t, fmt } = format;
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const close = (): void => void navigate(controls.closeHref);
  const monday = mondayOf(place.date);
  const sunday = addDays(monday, 6);
  const inWeek = data.plan.filter((item) => item.day >= monday && item.day <= sunday).length;

  const save = async (): Promise<void> => {
    const made = weekToTemplate(data.plan, monday, name, controls.newId());
    if (!made.ok) {
      setError(made.error === "empty-template" ? fill(t("tpl.saveEmpty"), { from: fmt.day(monday), to: fmt.day(sunday) }) : t("tpl.nameNeed"));
      return;
    }
    const written = await saveTemplate(ctx, made.value);
    if (!written.ok) {
      setError(fill(t("mp.failed"), { reason: written.error }));
      return;
    }
    setName("");
    setError(null);
    controls.say(fill(t("tpl.saved"), { name: made.value.name }));
  };

  return (
    <Sheet
      title={t("tpl.title")}
      subtitle={fill(t("mp.weekOf"), { from: fmt.day(monday), to: fmt.day(sunday) })}
      closeLabel={t("mp.close")}
      onClose={close}
      actions={
        <ActionBar
          label={t("tpl.title")}
          primary={
            <Button disabled={name.trim() === "" || inWeek === 0} onClick={() => void save()}>
              {name.trim() === "" ? t("tpl.save") : fill(t("tpl.saveAs"), { name: name.trim() })}
            </Button>
          }
        />
      }
    >
      <p className={styles["muted"]}>{t("tpl.lead")}</p>
      <Section flush title={t("tpl.saveSection")}>
        <div className={styles["stack"]}>
          {inWeek === 0 && <Callout>{fill(t("tpl.saveEmpty"), { from: fmt.day(monday), to: fmt.day(sunday) })}</Callout>}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <Field
              label={t("tpl.name")}
              hint={t("tpl.nameHint")}
              value={name}
              maxLength={80}
              autoComplete="off"
              onChange={(event) => {
                setName(event.target.value);
                setError(null);
              }}
              {...(error === null ? {} : { error })}
            />
          </form>
        </div>
      </Section>
      <Section flush title={t("tpl.listSection")} meta={templates.ready ? String(templates.list.length) : undefined}>
        {templates.ready && templates.list.length === 0 ? (
          <Callout title={t("tpl.none")}>{t("tpl.noneBody")}</Callout>
        ) : (
          <List label={t("tpl.listSection")}>
            {templates.list.map((template) => (
              <ListItem
                key={template.id}
                title={
                  <Link to={controls.href({ sheet: "template", template: template.id })}>
                    {template.name}
                  </Link>
                }
                description={fill(t("tpl.summary"), { count: String(template.entries.length), days: String(templateDays(template)) })}
              />
            ))}
          </List>
        )}
      </Section>
    </Sheet>
  );
}
