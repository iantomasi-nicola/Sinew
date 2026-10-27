import { useState, type CSSProperties, type ReactNode } from "react";
import { Button, Card, Chip, EmptyState, ErrorState, Field, ProvenanceBadge, Skeleton, Switch } from "@sinew/ui";
import { useT } from "../i18n/LocaleProvider";
import type { MessageKey } from "../i18n/messages";
import page from "./Page.module.css";
import styles from "./StyleGuide.module.css";

/** Colour roles shown in the guide, in the order of the tokens file. */
export const SHOWN_ROLES = [
  "primary", "on-primary", "primary-container", "on-primary-container",
  "secondary", "secondary-container", "tertiary", "error", "error-container",
  "surface", "surface-container-low", "surface-container", "surface-container-high", "surface-container-highest",
  "on-surface", "on-surface-variant", "outline", "outline-variant",
] as const;

function Section({ title, children }: { readonly title: string; readonly children: ReactNode }) {
  return (
    <details className={styles["section"]}>
      <summary className={styles["summary"]}>{title}</summary>
      <div className={styles["body"]}>{children}</div>
    </details>
  );
}

export function StyleGuide() {
  const t = useT();
  const [reminder, setReminder] = useState(true);
  const [sports, setSports] = useState<ReadonlySet<string>>(new Set(["run"]));
  const toggle = (id: string) => (on: boolean) =>
    setSports((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const sportChips: readonly (readonly [string, MessageKey])[] = [
    ["run", "style.chipRun"],
    ["cali", "style.chipCali"],
    ["bike", "style.chipBike"],
  ];

  return (
    <>
      <h1 className={page["title"]}>{t("style.title")}</h1>
      <p className={page["lead"]}>{t("style.intro")}</p>

      <Section title={t("style.colors")}>
        <p className={styles["muted"]}>{t("style.colorsBody")}</p>
        <div className={styles["swatches"]}>
          {SHOWN_ROLES.map((role) => (
            <div key={role} className={styles["swatch"]}>
              <span className={styles["chipColor"]} style={{ "--swatch": `var(--color-${role})` } as CSSProperties} />
              {role}
            </div>
          ))}
        </div>
      </Section>

      <Section title={t("style.type")}>
        <p className={styles["headline"]}>{t("style.sampleHeadline")}</p>
        <p className={styles["title"]}>{t("style.sampleTitle")}</p>
        <p className={styles["text"]}>{t("style.sampleBody")}</p>
        <p className={styles["label"]}>{t("style.sampleLabel")}</p>
        <p className={styles["mono"]}>{t("style.sampleMono")}</p>
      </Section>

      <Section title={t("style.buttons")}>
        <div className={styles["row"]}>
          <Button>{t("style.btnFilled")}</Button>
          <Button variant="tonal">{t("style.btnTonal")}</Button>
          <Button variant="text">{t("style.btnText")}</Button>
        </div>
        <div className={styles["row"]}>
          <Button busy>{t("style.btnBusy")}</Button>
          <Button disabled>{t("style.btnDisabled")}</Button>
        </div>
      </Section>

      <Section title={t("style.fields")}>
        <Field label={t("style.fieldLabel")} hint={t("style.fieldHint")} inputMode="decimal" />
        <Field label={t("style.fieldLabel")} defaultValue="abc" error={t("style.fieldError")} />
      </Section>

      <Section title={t("style.choices")}>
        <Switch checked={reminder} onChange={setReminder}>
          {t("style.switch")}
        </Switch>
        <div className={styles["row"]}>
          {sportChips.map(([id, label]) => (
            <Chip key={id} selected={sports.has(id)} onToggle={toggle(id)}>
              {t(label)}
            </Chip>
          ))}
        </div>
      </Section>

      <Section title={t("style.provenance")}>
        <p className={styles["muted"]}>{t("style.provenanceBody")}</p>
        <div className={styles["row"]}>
          <ProvenanceBadge provenance="measured" label={t("style.measured")} />
          <ProvenanceBadge provenance="derived" label={t("style.derived")} />
          <ProvenanceBadge provenance="estimated" label={t("style.estimated")} />
        </div>
      </Section>

      <Section title={t("style.states")}>
        <Card>
          <p className={styles["muted"]}>{t("style.loading")}</p>
          <Skeleton width="60%" />
          <Skeleton />
        </Card>
        <Card level="raised">
          <EmptyState title={t("style.emptyTitle")} action={<Button variant="tonal">{t("style.emptyAction")}</Button>}>
            {t("style.emptyBody")}
          </EmptyState>
        </Card>
        <Card>
          <ErrorState title={t("style.errorTitle")} action={<Button variant="tonal">{t("style.errorAction")}</Button>}>
            {t("style.errorBody")}
          </ErrorState>
        </Card>
      </Section>

      <Section title={t("style.layout")}>
        <p className={styles["muted"]}>{t("style.layoutBody")}</p>
      </Section>
    </>
  );
}
