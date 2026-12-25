import { EmptyState, List, ListItem, PageHeader, Section } from "@sinew/ui";
import { BackLink } from "../../components/BackLink";
import { useCatalog } from "../../i18n/catalog";
import { fill, useFormat } from "./format";
import styles from "./Icu.module.css";
import { ICU_MESSAGES, reasonKey, type IcuKey } from "./messages";
import { useIcuStatus } from "./useIcu";

/** `/intervals/issues` — what the last read dropped, set aside or left as it was, one line each. */
export function Issues() {
  const t = useCatalog(ICU_MESSAGES);
  const format = useFormat(ICU_MESSAGES);
  const { state } = useIcuStatus();
  const summary = state.summary;
  const kind = (value: string): string => {
    const key = `issues.kind.${value}` as IcuKey;
    return key in ICU_MESSAGES.it ? t(key) : value;
  };
  const reason = (value: string): string => {
    const key = reasonKey(value);
    return key === null ? value : t(key);
  };
  return (
    <>
      <PageHeader back={<BackLink to="/intervals">{t("icu.back")}</BackLink>} title={t("issues.title")} subtitle={t("issues.lead")} />
      {summary === null ? (
        <EmptyState title={t("issues.never")}>{t("issues.neverBody")}</EmptyState>
      ) : summary.quarantinedCount + summary.untranslatedCount + summary.conflicts + summary.missingRemote === 0 ? (
        <EmptyState title={t("issues.none")}>{t("issues.noneBody")}</EmptyState>
      ) : (
        <div className={styles["stack"]}>
          {summary.quarantinedCount > 0 && (
            <Section title={t("issues.quarantined")} description={t("issues.quarantinedBody")}>
              <List label={t("issues.quarantined")}>
                {summary.quarantined.map((q, i) => (
                  <ListItem key={`${q.kind}-${i}`} title={kind(q.kind)} description={q.reason} />
                ))}
              </List>
              {summary.quarantinedCount > summary.quarantined.length && <p className={styles["note"]}>{fill(t("issues.more"), { count: format.number(summary.quarantinedCount - summary.quarantined.length, 0) })}</p>}
            </Section>
          )}
          {summary.untranslatedCount > 0 && (
            <Section title={t("issues.untranslated")}>
              <List label={t("issues.untranslated")}>
                {summary.untranslated.map((u, i) => (
                  <ListItem key={`${u.kind}-${u.icuId}-${i}`} title={reason(u.reason)} description={`${kind(u.kind)} ${u.icuId}`} />
                ))}
              </List>
              {summary.untranslatedCount > summary.untranslated.length && <p className={styles["note"]}>{fill(t("issues.more"), { count: format.number(summary.untranslatedCount - summary.untranslated.length, 0) })}</p>}
            </Section>
          )}
          {summary.conflicts + summary.missingRemote > 0 && (
            <List label={t("issues.conflicts")}>
              {summary.conflicts > 0 && <ListItem title={t("issues.conflicts")} description={t("issues.conflictsBody")} value={format.number(summary.conflicts, 0)} />}
              {summary.missingRemote > 0 && <ListItem title={t("issues.missing")} description={t("issues.missingBody")} value={format.number(summary.missingRemote, 0)} />}
            </List>
          )}
        </div>
      )}
    </>
  );
}
