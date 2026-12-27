import { restoreSessions } from "@sinew/data";
import { ActionBar, Button, buttonClassName, Card, Chevron, EmptyState, ErrorState, List, ListItem, PageHeader, Skeleton } from "@sinew/ui";
import { Link } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { CONNECTED_MESSAGES } from "./connected-messages";
import { useIcuData, type IcuData } from "./data";
import { fill, useFormat, type Format } from "./format";
import styles from "./Icu.module.css";
import { ICU_MESSAGES, type IcuKey } from "./messages";
import { type IcuState } from "./state";
import { useRemovals } from "./removals";
import { SessionDoors } from "./SessionDoors";
import { SESSION_MESSAGES } from "./session-messages";
import { tookText } from "./sessionText";
import { useCredentials, useIcuStatus, useSyncNow } from "./useIcu";
import { useNotice } from "./useNotice";
import { useSessions, type SharedSessions } from "./useSessions";

export const ICU_PATH = "/intervals";

/** `/intervals` — the state of the connection, a button to read now, and the doors to what was read. */
export function Icu() {
  return <WithRuntime>{(runtime) => <IcuHome runtime={runtime} />}</WithRuntime>;
}

function IcuHome({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(ICU_MESSAGES);
  const { state } = useCredentials(runtime);
  const data = useIcuData(runtime);
  const status = useIcuStatus();
  const shared = useSessions(runtime);
  // The connection link is the header's one action only once connected; before that the empty state below has the one primary action.
  // While the key is being read, a read that succeeded before says so already: the page does not move when the link would arrive.
  const connected = state.phase === "ready" ? state.credentials !== null : state.phase === "loading" && status.state.lastOkAt !== null;
  const header = (
    <PageHeader
      back={<BackLink to="/settings">{t("icu.backSettings")}</BackLink>}
      title={t("icu.title")}
      subtitle={t("icu.lead")}
      {...(connected ? { action: <Link className={buttonClassName("tonal")} to={`${ICU_PATH}/connect`}>{t("icu.settings")}</Link> } : {})}
    />
  );
  if (state.phase === "loading" || data.status === "loading" || shared.status === "loading") {
    return (
      <>
        {header}
        <Skeleton height="12rem" />
      </>
    );
  }
  if (state.phase === "unreadable" || data.status === "failed" || shared.status === "failed") {
    return (
      <>
        {header}
        <ErrorState retry title={t("icu.failedLoad")}>{t("icu.failedLoadBody")}</ErrorState>
      </>
    );
  }
  if (state.credentials === null) {
    return (
      <>
        {header}
        <EmptyState title={t("icu.none.title")} action={<Link className={buttonClassName("filled")} to={`${ICU_PATH}/connect`}>{t("icu.none.action")}</Link>}>
          {t("icu.none.body")}
        </EmptyState>
      </>
    );
  }
  return (
    <>
      {header}
      <Connected runtime={runtime} data={data.data} sessions={shared.sessions} />
    </>
  );
}

/** The sentence that says how the last read went: an error in the error colour, otherwise when it happened. */
function statusLine(format: Format<IcuKey>, state: IcuState, syncing: boolean): { readonly text: string; readonly problem: boolean } {
  if (syncing) return { text: format.t("icu.syncing"), problem: false };
  if (state.lastError !== null) return { text: format.t(`icu.error.${state.lastError}`), problem: state.lastError !== "offline" };
  if (state.lastOkAt === null) return { text: format.t("icu.never"), problem: false };
  return { text: fill(format.t("icu.last"), { when: format.dateTime(state.lastOkAt) }), problem: false };
}

function Connected({ runtime, data, sessions }: { readonly runtime: AppRuntime; readonly data: IcuData; readonly sessions: SharedSessions }) {
  const format = useFormat(ICU_MESSAGES);
  const { t } = format;
  const c = useCatalog(CONNECTED_MESSAGES);
  const queued = data.planned.filter((w) => w.sync === "needs-send").length;
  const { state, syncing } = useIcuStatus();
  const syncNow = useSyncNow(runtime);
  const s = useCatalog(SESSION_MESSAGES);
  const { kind } = useRemovals();
  const unsure = kind === "incomplete" || kind === "empty-answer" ? kind : null;
  const { say, snackbar } = useNotice();
  const refresh = async (): Promise<void> => {
    const outcome = await syncNow();
    if (outcome.kind !== "done" || outcome.removed.length === 0) return;
    const { removed } = outcome;
    say({ text: tookText(s, removed.length), undo: async () => (await restoreSessions(runtime.data.ctx, removed)).ok, undone: s("ss.backAgain") });
  };
  const line = statusLine(format, state, syncing);
  const changed = state.summary === null ? null : Object.values(state.summary.written).reduce((a, b) => a + b, 0);
  const trouble = state.summary === null ? 0 : state.summary.quarantinedCount + state.summary.untranslatedCount + state.summary.conflicts + state.summary.missingRemote;

  const rows: readonly { readonly to: string; readonly title: IcuKey; readonly body: IcuKey; readonly count: number }[] = [
    { to: `${ICU_PATH}/activities`, title: "icu.row.activities", body: "icu.row.activitiesBody", count: data.activities.length },
    { to: `${ICU_PATH}/planned`, title: "icu.row.planned", body: "icu.row.plannedBody", count: data.planned.length },
    { to: `${ICU_PATH}/wellness`, title: "icu.row.wellness", body: "icu.row.wellnessBody", count: data.steps.length + data.weighIns.length + data.wellness.length },
  ];

  return (
    <div className={styles["stack"]}>
      <Card>
        <div className={styles["stack"]}>
          <p className={line.problem ? styles["problem"] : styles["status"]} role={line.problem ? "alert" : "status"}>
            {line.text}
          </p>
          {!syncing && state.lastError === null && changed !== null && !(changed === 0 && (snackbar !== null || unsure !== null)) && <p className={styles["note"]}>{changed === 0 ? t("icu.updatedNone") : fill(t("icu.updated"), { count: format.number(changed, 0) })}</p>}
          {!syncing && unsure !== null && <p className={styles["note"]}>{s(`ss.notice.${unsure}`)}</p>}
          <ActionBar compact primary={<Button busy={syncing} onClick={() => void refresh()}>{syncing ? t("icu.syncing") : t("icu.syncNow")}</Button>} />
          <p className={styles["note"]}>{t("icu.auto")}</p>
        </div>
      </Card>
      <List>
        {rows.map((row) => (
          <ListItem key={row.to} title={<Link to={row.to}>{t(row.title)}</Link>} description={t(row.body)} value={format.number(row.count, 0)} action={<Chevron />} />
        ))}
        <SessionDoors sessions={sessions} />
        {queued > 0 && <ListItem title={<Link to={`${ICU_PATH}/send`}>{c("sd.row")}</Link>} description={c("sd.rowBody")} value={format.number(queued, 0)} action={<Chevron />} />}
        {trouble > 0 && <ListItem title={<Link to={`${ICU_PATH}/issues`}>{t("icu.row.issues")}</Link>} description={t("icu.row.issuesBody")} value={format.number(trouble, 0)} action={<Chevron />} />}
      </List>
      {data.unreadable > 0 && <p className={styles["note"]}>{fill(t("unreadable"), { count: format.number(data.unreadable, 0) })}</p>}
      {snackbar}
    </div>
  );
}
