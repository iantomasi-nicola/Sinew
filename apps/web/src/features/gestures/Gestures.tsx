import { List, ListItem, PageHeader, Section } from "@sinew/ui";
import { BackLink } from "../../components/BackLink";
import { useCatalog } from "../../i18n/catalog";
import { Keys } from "../mealplan/KeysSheet";
import { MEALPLAN_MESSAGES } from "../mealplan/messages";
import { PLAN_KEYS } from "../mealplan/planKeys";
import { SHORTCUTS } from "../mealplan/shortcuts";
import { areaKey, GESTURE_MESSAGES, globalKey, swipeKeys } from "./messages";
import { GLOBAL_KEYS, SWIPES } from "./table";
import { GESTURE_WORDS } from "./words";
import styles from "./Gestures.module.css";

/** `/settings/gestures` — every swipe and every key of the app, drawn from the gesture table and from the planner's own key lists, so what is listed is what works. */
export function Gestures() {
  const t = useCatalog(GESTURE_MESSAGES);
  const word = useCatalog(GESTURE_WORDS);
  const plan = useCatalog(MEALPLAN_MESSAGES);
  const cap = (key: string): string => (key === "Mod" ? t("g.mod") : key === "Shift" ? t("g.shift") : key);
  const planCap = (key: string): string => (key === "Maiusc" ? plan("kb.shift") : key === "Canc" ? plan("kb.delete") : key);
  return (
    <>
      <PageHeader back={<BackLink to="/settings">{t("g.back")}</BackLink>} title={t("g.title")} subtitle={t("g.lead")} />
      <Section title={t("g.swipes")} description={t("g.swipesLead")}>
        <List label={t("g.swipes")}>
          {SWIPES.map((swipe) => {
            const [does, alt] = swipeKeys(swipe.id);
            return (
              <ListItem
                key={swipe.id}
                title={`${t(areaKey(swipe.area))} · ${word(swipe.id)}`}
                description={
                  <>
                    <span>{t(does)}</span>
                    {swipe.direction === "end" && <span>{t("g.towardsEnd")}</span>}
                    <span>{t("g.alt").replace("{what}", t(alt))}</span>
                    {swipe.effect === "opens" && <span>{t("g.opens")}</span>}
                  </>
                }
              />
            );
          })}
        </List>
        <p className={styles["note"]}>{t("g.rules")}</p>
      </Section>
      <Section title={t("g.keys")} description={t("g.keysLead")}>
        <List label={t("g.keysApp")}>
          {GLOBAL_KEYS.map((key) => (
            <ListItem key={key.id} title={t(globalKey(key.id))} value={<Keys keys={key.keycaps.map(cap)} />} />
          ))}
        </List>
      </Section>
      <Section title={t("g.keysPlan")}>
        <List label={t("g.keysPlan")}>
          {SHORTCUTS.map((shortcut) => (
            <ListItem key={shortcut.id} title={plan(shortcut.label)} value={<Keys keys={["Alt", plan("kb.shift"), shortcut.keycap]} />} />
          ))}
        </List>
      </Section>
      <Section title={t("g.keysPlanRow")}>
        <List label={t("g.keysPlanRow")}>
          {PLAN_KEYS.map((key) => (
            <ListItem key={key.id} title={plan(key.label)} value={<Keys keys={key.keycaps.map(planCap)} />} />
          ))}
        </List>
      </Section>
    </>
  );
}
