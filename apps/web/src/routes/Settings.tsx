import { Mark } from "../brand/Mark";
import { Card, PageHeader, SegmentedControl } from "@sinew/ui";
import { PALETTE_IDS, PALETTES } from "@sinew/tokens/palettes";
import { useCatalog } from "../i18n/catalog";
import { useLocale } from "../i18n/LocaleProvider";
import { LOCALES, type MessageKey } from "../i18n/messages";
import { usePalette } from "../theme/PaletteProvider";
import styles from "./Page.module.css";
import { SETTINGS_MESSAGES } from "./settings-messages";
import { KeysSettingsLink } from "../features/ai/SettingsLink";
import { IcuSettingsLink } from "../features/icu/SettingsLink";
import { ScaleSettingsLink } from "../features/scale/SettingsLink";
import { BUILD_INFO } from "../build-info";
import { GesturesSettingsLink } from "../features/gestures/SettingsLink";
import { SettingsData } from "./SettingsData";

export function Settings() {
  const { locale, setLocale, t } = useLocale();
  const ts = useCatalog(SETTINGS_MESSAGES);
  const { palette, setPalette } = usePalette();
  return (
    <>
      <PageHeader title={ts("settings.title")} subtitle={ts("settings.subtitle")} />
      <div className={styles["grid"]}>
        <div className={styles["stack"]}>
          <Card>
            <div className={styles["block"]}>
              <h2 className={styles["heading"]}>{ts("settings.language")}</h2>
              <SegmentedControl label={ts("settings.language")} value={locale} options={LOCALES.map((l) => ({ value: l, label: t(`settings.language.${l}` satisfies MessageKey) }))} onChange={setLocale} />
            </div>
            <div className={styles["block"]}>
              <h2 className={styles["heading"]}>{ts("settings.palette")}</h2>
              <SegmentedControl
                label={ts("settings.palette")}
                value={palette}
                layout="fill"
                options={PALETTE_IDS.map((id) => ({ value: id, label: t(`palette.${id}` satisfies MessageKey), swatch: PALETTES[id].seed }))}
                onChange={setPalette}
              />
            </div>
            <p className={styles["lead"]}>{ts("settings.appearanceHint")}</p>
          </Card>
        </div>
        <div className={styles["stack"]}>
          <KeysSettingsLink />
          <IcuSettingsLink />
          <ScaleSettingsLink />
          <GesturesSettingsLink />
          <SettingsData />
          <Card>
            <h2 className={styles["heading"]}>{ts("settings.about")}</h2>
            <div className={styles["about"]}>
              <Mark size="m" />
              <div className={styles["aboutText"]}>
                <p className={styles["product"]}>Sinew</p>
                <p className={styles["lead"]}>{ts("settings.version").replace("{version}", BUILD_INFO.version).replace("{commit}", BUILD_INFO.commit).replace("{date}", BUILD_INFO.builtAt.replaceAll("-", "\u2011"))}</p>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </>
  );
}
