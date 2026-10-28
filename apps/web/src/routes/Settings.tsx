import { Card, Chip } from "@sinew/ui";
import { useCatalog } from "../i18n/catalog";
import { useLocale } from "../i18n/LocaleProvider";
import { PALETTE_IDS } from "@sinew/tokens/palettes";
import { LOCALES, type MessageKey } from "../i18n/messages";
import { usePalette } from "../theme/PaletteProvider";
import styles from "./Page.module.css";
import { SETTINGS_MESSAGES } from "./settings-messages";
import { AiKeys } from "../features/ai/AiKeys";
import { SettingsData } from "./SettingsData";

export function Settings() {
  const { locale, setLocale, t } = useLocale();
  const ts = useCatalog(SETTINGS_MESSAGES);
  const { palette, setPalette } = usePalette();
  return (
    <>
      <h1 className={styles["title"]}>{ts("settings.title")}</h1>
      <Card>
        <div className={styles["stack"]} role="group" aria-labelledby="lang-label">
          <h2 id="lang-label" className={styles["lead"]}>
            {ts("settings.language")}
          </h2>
          <div className={styles["choices"]}>
            {LOCALES.map((l) => (
              <Chip key={l} selected={locale === l} onToggle={() => setLocale(l)}>
                {t(`settings.language.${l}` satisfies MessageKey)}
              </Chip>
            ))}
          </div>
          <p className={styles["lead"]}>{ts("settings.languageHint")}</p>
        </div>
      </Card>
      <Card>
        <div className={styles["stack"]} role="group" aria-labelledby="palette-label">
          <h2 id="palette-label" className={styles["lead"]}>
            {ts("settings.palette")}
          </h2>
          <div className={styles["choices"]}>
            {PALETTE_IDS.map((id) => (
              <Chip key={id} selected={palette === id} onToggle={() => setPalette(id)}>
                {t(`palette.${id}` satisfies MessageKey)}
              </Chip>
            ))}
          </div>
          <p className={styles["lead"]}>{ts("settings.paletteHint")}</p>
        </div>
      </Card>
      <Card>
        <div className={styles["stack"]}>
          <h2 className={styles["lead"]}>{ts("settings.motion")}</h2>
          <p className={styles["lead"]}>{ts("settings.motionBody")}</p>
        </div>
      </Card>
      <AiKeys />
      <SettingsData />
    </>
  );
}
