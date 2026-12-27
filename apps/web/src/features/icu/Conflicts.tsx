import { conflictFields, fieldValue, type ConflictChoice, type SessionField, type SyncedSession } from "@sinew/domain";
import { ActionBar, Button, Card, Disclosure, EmptyState, ErrorState, PageHeader, SegmentedControl, Skeleton } from "@sinew/ui";
import { useState } from "react";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useFormat } from "./format";
import { ICU_MESSAGES } from "./messages";
import { chooseVersion } from "./session-actions";
import { fieldKey, type SessionKey } from "./session-messages";
import styles from "./Sessions.module.css";
import { SESSION_CATALOG, sessionFacts, sessionTitle, valueText } from "./sessionText";
import { useNotice } from "./useNotice";
import { useSessions } from "./useSessions";

/** `/intervals/conflicts` — the sessions changed both here and on intervals.icu: the two versions side by side, and the person's choice. */
export function Conflicts() {
  const t = useCatalog(SESSION_CATALOG);
  return (
    <>
      <PageHeader back={<BackLink to="/intervals">{t("ss.back")}</BackLink>} title={t("ss.conflicts")} subtitle={t("ss.conflicts.lead")} />
      <WithRuntime>{(runtime) => <Body runtime={runtime} />}</WithRuntime>
    </>
  );
}

function Body({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(SESSION_CATALOG);
  const ti = useCatalog(ICU_MESSAGES);
  const state = useSessions(runtime);
  const { say, fail, snackbar } = useNotice();
  if (state.status === "loading") return <Skeleton height="12rem" />;
  if (state.status === "failed") return <ErrorState retry title={ti("icu.failedLoad")}>{ti("icu.failedLoadBody")}</ErrorState>;

  const choose = async (session: SyncedSession, choices: Choices, said: SessionKey): Promise<void> => {
    const written = await chooseVersion(runtime.data.ctx, session.activity.id, choices);
    if (written.ok) say({ text: t(said), undo: written.value.undo });
    else fail();
  };
  const { conflicts } = state.sessions;
  return (
    <div className={styles["form"]}>
      {conflicts.length === 0 && <EmptyState title={t("ss.conflicts.none")}>{t("ss.conflicts.noneBody")}</EmptyState>}
      {conflicts.map((session) => (
        <Conflict key={session.activity.id} session={session} onChoose={(choices, said) => void choose(session, choices, said)} />
      ))}
      {snackbar}
    </div>
  );
}

type Choices = Readonly<{ [F in SessionField]?: ConflictChoice }>;

function Conflict({ session, onChoose }: { readonly session: SyncedSession; readonly onChoose: (choices: Choices, said: SessionKey) => void }) {
  const format = useFormat(SESSION_CATALOG);
  const { t } = format;
  const [choices, setChoices] = useState<Choices>({});
  const fields = conflictFields(session);
  const title = sessionTitle(format, session);
  const all = (choice: ConflictChoice): Choices => Object.fromEntries(fields.map((f) => [f, choice]));
  const text = (field: SessionField, choice: ConflictChoice): string => valueText(format, field, choice === "mine" ? fieldValue(session, field) : (session.edits[field]?.incoming ?? null));
  const chosen = (field: SessionField): ConflictChoice => choices[field] ?? "mine";
  return (
    <Card>
      <div className={styles["stack"]}>
        <div>
          <h2 className={styles["heading"]}>{title}</h2>
          <p className={styles["note"]}>{sessionFacts(format, session)}</p>
        </div>
        <table className={styles["versions"]} aria-label={title}>
          <thead>
            <tr>
              <th scope="col">{t("ss.value")}</th>
              <th scope="col">{t("ss.mine")}</th>
              <th scope="col">{t("ss.theirs")}</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((field) => (
              <tr key={field}>
                <th scope="row">{t(fieldKey(field))}</th>
                <td>{text(field, "mine")}</td>
                <td>{text(field, "theirs")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <ActionBar
          compact
          label={title}
          tertiary={<Button variant="tonal" onClick={() => onChoose(all("mine"), "ss.chose.mine")}>{t("ss.keepMine")}</Button>}
          secondary={<Button variant="tonal" onClick={() => onChoose(all("theirs"), "ss.chose.theirs")}>{t("ss.useTheirs")}</Button>}
        />
        {fields.length > 1 && (
          <Disclosure flush title={t("ss.perField")}>
            <div className={styles["stack"]}>
              {fields.map((field) => (
                <div key={field} className={styles["field"]}>
                  <p className={styles["note"]} aria-hidden="true">
                    {t(fieldKey(field))}
                  </p>
                  <SegmentedControl
                    label={t(fieldKey(field))}
                    layout="fill"
                    value={chosen(field)}
                    options={[
                      { value: "mine", label: `${t("ss.mine")}: ${text(field, "mine")}` },
                      { value: "theirs", label: `${t("ss.theirs")}: ${text(field, "theirs")}` },
                    ]}
                    onChange={(choice) => setChoices((previous) => ({ ...previous, [field]: choice }))}
                  />
                </div>
              ))}
              <ActionBar compact primary={<Button onClick={() => onChoose(Object.fromEntries(fields.map((f) => [f, chosen(f)])), "ss.chose.mixed")}>{t("ss.apply")}</Button>} />
            </div>
          </Disclosure>
        )}
      </div>
    </Card>
  );
}
