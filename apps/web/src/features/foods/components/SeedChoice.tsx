import { Button, Card } from "@sinew/ui";
import { useCatalog } from "../../../i18n/catalog";
import styles from "../Foods.module.css";
import { FOODS_MESSAGES } from "../messages";

/**
 * A new food arrives (a description, an import) on a screen that already keeps an unsaved draft: neither wins in silence (SNW-682).
 * The person picks the new text or goes on with the draft.
 */
export function SeedChoice({ onUseNew, onKeepDraft }: { readonly onUseNew: () => void; readonly onKeepDraft: () => void }) {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <Card aria-label={t("seed.title")}>
      <p className={styles["plain"]}>{t("seed.title")}</p>
      <p className={styles["fieldHint"]}>{t("seed.body")}</p>
      <div className={styles["choiceRow"]}>
        <Button onClick={onUseNew}>{t("seed.useNew")}</Button>
        <Button variant="tonal" onClick={onKeepDraft}>
          {t("seed.keepDraft")}
        </Button>
      </div>
    </Card>
  );
}
