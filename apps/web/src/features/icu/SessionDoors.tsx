import { Chevron, List, ListItem } from "@sinew/ui";
import { Link } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import { useRemovals } from "./removals";
import { SESSION_MESSAGES, type SessionKey } from "./session-messages";
import type { SharedSessions } from "./useSessions";

/** The rows that lead to what is to decide and to what was removed; a row with nothing behind it is not shown, except the ones asked for with `always`. */
export function SessionDoors({ sessions, always = false }: { readonly sessions: SharedSessions; readonly always?: boolean }) {
  const t = useCatalog(SESSION_MESSAGES);
  const waiting = useRemovals().ids.length;
  const rows: readonly { readonly to: string; readonly title: SessionKey; readonly body: SessionKey; readonly count: number; readonly show: boolean }[] = [
    { to: "/intervals/conflicts", title: "ss.conflicts", body: "ss.conflictsBody", count: sessions.conflicts.length, show: always || sessions.conflicts.length > 0 },
    { to: "/intervals/removed", title: "ss.confirm", body: "ss.confirmBody", count: waiting, show: waiting > 0 },
    { to: "/intervals/removed", title: "ss.removed", body: "ss.removedBody", count: sessions.removed.length, show: always || sessions.removed.length > 0 },
  ];
  return rows
    .filter((row) => row.show)
    .map((row) => <ListItem key={row.title} title={<Link to={row.to}>{t(row.title)}</Link>} description={t(row.body)} value={String(row.count)} action={<Chevron />} />);
}

/** The same rows as a list of their own (the page of the connection). */
export function SessionDoorsList({ sessions }: { readonly sessions: SharedSessions }) {
  return (
    <List label="intervals.icu">
      <SessionDoors sessions={sessions} always />
    </List>
  );
}
