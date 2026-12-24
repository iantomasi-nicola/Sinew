import { List, ListItem, Section, Sheet } from "@sinew/ui";
import { useNavigate } from "react-router";
import type { Controls } from "./controls";
import styles from "./MealPlan.module.css";
import { PLAN_KEYS } from "./planKeys";
import { SHORTCUTS } from "./shortcuts";

/** A row of key caps: the keys to press together, each in its own `<kbd>`. */
export function Keys({ keys }: { readonly keys: readonly string[] }) {
  return (
    <span className={styles["keys"]}>
      {keys.map((key) => (
        <kbd key={key} className={styles["key"]}>
          {key}
        </kbd>
      ))}
    </span>
  );
}

/** «Scorciatoie»: every key of the planner on a computer. It reads the same list the handler reads, so the sheet cannot drift from what works. */
export function KeysSheet({ controls }: { readonly controls: Controls }) {
  const { format } = controls;
  const { t } = format;
  const navigate = useNavigate();
  const close = (): void => void navigate(controls.closeHref);
  const prefix = ["Alt", t("kb.shift")];
  return (
    <Sheet title={t("kb.title")} closeLabel={t("mp.close")} onClose={close}>
      <p className={styles["muted"]}>{t("kb.lead")}</p>
      <Section title={t("kb.section")}>
        <List label={t("kb.title")}>
          {SHORTCUTS.map((shortcut) => (
            <ListItem key={shortcut.id} title={t(shortcut.label)} value={<Keys keys={[...prefix, shortcut.keycap]} />} />
          ))}
          <ListItem title={t("kb.undo")} value={<Keys keys={["Ctrl", "Z"]} />} />
          <ListItem title={t("kb.redo")} value={<Keys keys={["Ctrl", t("kb.shift"), "Z"]} />} />
        </List>
      </Section>
      <Section title={t("kb.plan")}>
        <p className={styles["muted"]}>{t("kb.planLead")}</p>
        <List label={t("kb.plan")}>
          {PLAN_KEYS.map((key) => (
            <ListItem key={key.id} title={t(key.label)} value={<Keys keys={key.keycaps.map((cap) => (cap === "Maiusc" ? t("kb.shift") : cap === "Canc" ? t("kb.delete") : cap))} />} />
          ))}
        </List>
      </Section>
    </Sheet>
  );
}
