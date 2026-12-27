import { conflictFields, SESSION_FIELDS, type SyncedSession } from "@sinew/domain";
import { buttonClassName, Facts } from "@sinew/ui";
import { Link } from "react-router";
import { useFormat } from "./format";
import { fieldKey } from "./session-messages";
import { SESSION_CATALOG, valueText } from "./sessionText";
import styles from "./Sessions.module.css";

/** What the person changed on a session of intervals.icu, next to what intervals.icu says; with a conflict, the door to the choice. Nothing for an untouched one. */
export function SessionEditsNote({ session }: { readonly session: SyncedSession }) {
  const format = useFormat(SESSION_CATALOG);
  const { t } = format;
  const edited = SESSION_FIELDS.flatMap((field) => {
    const edit = session.edits[field];
    return edit === undefined ? [] : [{ label: t(fieldKey(field)), value: valueText(format, field, edit.incoming === undefined ? edit.imported : edit.incoming) }];
  });
  if (edited.length === 0) return null;
  return (
    <section className={styles["field"]} aria-label={t("ss.there")}>
      <p className={styles["note"]} aria-hidden="true">
        {t("ss.there")}
      </p>
      <Facts items={edited} />
      {conflictFields(session).length > 0 && (
        <div>
          <Link className={buttonClassName("tonal")} to="/intervals/conflicts">
            {t("ss.decide")}
          </Link>
        </div>
      )}
    </section>
  );
}
