import { restoreSessions } from "@sinew/data";
import { isEdited, RESTORE_DAYS, type SyncedSession } from "@sinew/domain";
import { ActionBar, Button, ConfirmAction, EmptyState, ErrorState, List, ListItem, PageHeader, Section, Skeleton } from "@sinew/ui";
import { useEffect, useState } from "react";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { fill, useFormat } from "./format";
import { ICU_MESSAGES } from "./messages";
import { useRemovals } from "./removals";
import { confirmRemovals, linkedSessions } from "./session-actions";
import styles from "./Sessions.module.css";
import { SESSION_CATALOG, sessionFacts, sessionTitle, tookText } from "./sessionText";
import { useNotice } from "./useNotice";
import { byDay, useSessions } from "./useSessions";

const DAY_MS = 86_400_000;
/** A year of sessions can be waiting here: they are shown this many at a time. */
const PAGE = 40;

/** `/intervals/removed` — the sessions that are no longer on intervals.icu: the ones that wait for an answer, and the ones that can be brought back. */
export function Removed() {
  const t = useCatalog(SESSION_CATALOG);
  return (
    <>
      <PageHeader back={<BackLink to="/intervals">{t("ss.back")}</BackLink>} title={t("ss.removed")} subtitle={t("ss.removed.lead")} />
      <WithRuntime>{(runtime) => <Body runtime={runtime} />}</WithRuntime>
    </>
  );
}

function Body({ runtime }: { readonly runtime: AppRuntime }) {
  const format = useFormat(SESSION_CATALOG);
  const { t } = format;
  const ti = useCatalog(ICU_MESSAGES);
  const { ctx } = runtime.data;
  const state = useSessions(runtime);
  const { ids } = useRemovals();
  const { say, fail, snackbar } = useNotice();
  const [shown, setShown] = useState(PAGE);
  if (state.status === "loading") return <Skeleton height="12rem" />;
  if (state.status === "failed") return <ErrorState retry title={ti("icu.failedLoad")}>{ti("icu.failedLoadBody")}</ErrorState>;

  const { byId, removed } = state.sessions;
  const waiting = ids.flatMap((id) => {
    const session = byId.get(id);
    return session?.activity.source === "intervals" ? [session] : [];
  }).sort(byDay);
  const restore = async (id: string): Promise<void> => {
    const back = await restoreSessions(ctx, [id]);
    if (back.ok) say({ text: t("ss.restored") });
    else if (back.error.code === "expired") say({ text: t("ss.restore.expired") });
    else fail();
  };
  const answer = async (choice: "remove" | "keep"): Promise<void> => {
    const done = await confirmRemovals(ctx, ids, choice);
    if (!done.ok) return fail();
    const gone = done.value.removed;
    if (gone.length === 0) return say({ text: t("ss.confirm.kept") });
    say({ text: tookText(t, gone.length), undo: async () => (await restoreSessions(ctx, gone)).ok, undone: t("ss.backAgain") });
  };
  const left = (removedAt: number): string => {
    const days = Math.ceil((removedAt + RESTORE_DAYS * DAY_MS - ctx.now()) / DAY_MS);
    return days <= 1 ? t("ss.removed.lastDay") : fill(t("ss.removed.left"), { days: String(days) });
  };
  return (
    <div className={styles["form"]}>
      {waiting.length > 0 && <Waiting runtime={runtime} sessions={waiting} onAnswer={(choice) => void answer(choice)} />}
      {removed.length === 0 ? (
        waiting.length === 0 && <EmptyState title={t("ss.removed.none")}>{t("ss.removed.noneBody")}</EmptyState>
      ) : (
        <List label={t("ss.removed")}>
          {removed.slice(0, shown).map(({ session, removedAt }) => (
            <ListItem
              key={session.activity.id}
              title={sessionTitle(format, session)}
              description={`${sessionFacts(format, session)} · ${left(removedAt)}`}
              action={
                <Button variant="tonal" aria-label={`${t("ss.restore")}: ${sessionTitle(format, session)}, ${format.day(session.activity.day)}`} onClick={() => void restore(session.activity.id)}>
                  {t("ss.restore")}
                </Button>
              }
            />
          ))}
        </List>
      )}
      {removed.length > shown && <ActionBar compact secondary={<Button variant="tonal" onClick={() => setShown((n) => n + PAGE)}>{t("ss.more")}</Button>} />}
      {snackbar}
    </div>
  );
}

/** Too many sessions gone at once: the whole list, what would stay anyway, and the two answers. */
function Waiting({ runtime, sessions, onAnswer }: { readonly runtime: AppRuntime; readonly sessions: readonly SyncedSession[]; readonly onAnswer: (choice: "remove" | "keep") => void }) {
  const format = useFormat(SESSION_CATALOG);
  const { t } = format;
  const [shown, setShown] = useState(PAGE);
  const [linked, setLinked] = useState<ReadonlySet<string> | null>(null);
  useEffect(() => {
    let current = true;
    void linkedSessions(runtime.data.store).then((ids) => current && setLinked(ids), () => undefined);
    return () => {
      current = false;
    };
  }, [runtime]);
  if (linked === null) return <Skeleton height="12rem" />;
  const stays = (s: SyncedSession): boolean => isEdited(s) || linked.has(s.activity.id);
  const count = String(sessions.filter((s) => !stays(s)).length);
  return (
    <Section title={t("ss.confirm")} meta={String(sessions.length)} description={t("ss.confirm.lead")}>
      <div className={styles["stack"]}>
        <List label={t("ss.confirm")}>
          {sessions.slice(0, shown).map((s) => (
            <ListItem key={s.activity.id} title={sessionTitle(format, s)} description={stays(s) ? `${sessionFacts(format, s)} · ${t("ss.confirm.stays")}` : sessionFacts(format, s)} />
          ))}
        </List>
        {sessions.length > shown && <ActionBar compact secondary={<Button variant="tonal" onClick={() => setShown((n) => n + PAGE)}>{t("ss.more")}</Button>} />}
        <div className={styles["actions"]}>
          <Button variant="tonal" onClick={() => onAnswer("keep")}>
            {t("ss.confirm.keep")}
          </Button>
          {count !== "0" && (
            <ConfirmAction label={fill(t("ss.confirm.remove"), { count })} prompt={fill(t("ss.confirm.prompt"), { count })} confirmLabel={t("ss.confirm.yes")} cancelLabel={t("ss.confirm.cancel")} onConfirm={() => onAnswer("remove")} />
          )}
        </div>
      </div>
    </Section>
  );
}
