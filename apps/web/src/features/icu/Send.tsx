import { ActionBar, Button, Callout, EmptyState, ErrorState, List, ListItem, PageHeader, Skeleton } from "@sinew/ui";
import { useCallback, useEffect, useState } from "react";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { CONNECTED_MESSAGES, type ConnectedKey } from "./connected-messages";
import { readCredentials } from "./credentials";
import { fill, useFormat } from "./format";
import { useIcuClient } from "./IcuClientContext";
import styles from "./Connected.module.css";
import { performSend, prepareSend, type SendItem, type SendPlanView, type SendResult } from "./send";

const FIELDS = ["start_date_local", "name", "type", "description", "moving_time"] as const;

type Load =
  | { readonly state: "loading" }
  | { readonly state: "ready"; readonly view: SendPlanView }
  | { readonly state: "failed"; readonly message: ConnectedKey };

/** `/intervals/send` — what would be written to intervals.icu, shown first; one tap sends it. */
export function Send() {
  const c = useCatalog(CONNECTED_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/intervals">{c("sd.back")}</BackLink>} title={c("sd.title")} subtitle={c("sd.lead")} />
      <WithRuntime>{(runtime) => <SendBody runtime={runtime} />}</WithRuntime>
    </>
  );
}

function SendBody({ runtime }: { readonly runtime: AppRuntime }) {
  const c = useCatalog(CONNECTED_MESSAGES);
  const client = useIcuClient();
  const format = useFormat();
  const [load, setLoad] = useState<Load>({ state: "loading" });
  const [results, setResults] = useState<readonly SendResult[] | null>(null);
  const [sending, setSending] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const run = useCallback(
    async (signal: AbortSignal) => {
      setLoad({ state: "loading" });
      setResults(null);
      if (navigator.onLine === false) return setLoad({ state: "failed", message: "sd.offline" });
      const credentials = await readCredentials(runtime.data.store).catch(() => null);
      if (credentials === null) return setLoad({ state: "failed", message: "sd.noCredentials" });
      const prepared = await prepareSend(runtime, client, credentials, signal);
      if (signal.aborted) return;
      setLoad(prepared.ok ? { state: "ready", view: prepared.view } : { state: "failed", message: `sd.error.${prepared.error}` as ConnectedKey });
    },
    [client, runtime],
  );
  useEffect(() => {
    const controller = new AbortController();
    void run(controller.signal);
    return () => controller.abort();
  }, [run, attempt]);

  if (load.state === "loading") return <Skeleton height="10rem" />;
  if (load.state === "failed") {
    return (
      <ErrorState title={c(load.message)}>
        <Button variant="tonal" onClick={() => setAttempt((n) => n + 1)}>{c("sd.again")}</Button>
      </ErrorState>
    );
  }
  const { view } = load;
  const sendable = view.items.filter((i) => i.kind === "send");
  const aligned = view.items.filter((i) => i.kind === "aligned");
  const confirm = async (): Promise<void> => {
    setSending(true);
    const credentials = await readCredentials(runtime.data.store).catch(() => null);
    if (credentials !== null) setResults(await performSend(runtime, client, credentials, view));
    setSending(false);
  };

  const describe = (item: SendItem): string => {
    if (item.kind === "problem") return c(`sd.problem.${item.problem}` as ConnectedKey);
    if (item.kind === "aligned") return c("sd.unchangedBody");
    const body = item.update.body as Readonly<Record<string, unknown>>;
    const when = typeof body["start_date_local"] === "string" ? body["start_date_local"].replace("T", " ").slice(0, 16) : null;
    const fields = FIELDS.filter((f) => f in body).map((f) => c(`sd.field.${f}`));
    return [item.update.kind === "create" ? c("sd.create") : fill(c("sd.changes"), { fields: fields.join(", ") }), ...(when === null ? [] : [when])].join(" · ");
  };
  const resultOf = (id: string): SendResult | undefined => results?.find((r) => r.id === id);
  const statusText = (r: SendResult): string =>
    r.status === "sent" ? c("sd.done.sent") : r.status === "aligned" ? c("sd.done.aligned") : r.status === "not-recorded" ? c("sd.done.notRecorded") : fill(c("sd.done.failed"), { reason: c(`sd.error.${r.error ?? "http"}` as ConnectedKey) });

  if (view.items.length === 0 && results === null) return <EmptyState title={c("sd.empty")}>{c("sd.emptyBody")}</EmptyState>;
  const sentCount = results?.filter((r) => r.status === "sent" || r.status === "aligned").length ?? 0;
  return (
    <div className={styles["stack"]}>
      <List label={c("sd.title")}>
        {view.items.map((item) => {
          const r = resultOf(item.planned.id);
          return <ListItem key={item.planned.id} title={item.planned.title} description={r === undefined ? `${format.day(item.planned.day)} · ${describe(item)}` : statusText(r)} {...(item.kind === "problem" ? { valueNote: c("sd.problem.title") } : {})} />;
        })}
      </List>
      {view.deletions > 0 && <Callout>{fill(c("sd.deletions"), { count: String(view.deletions) })}</Callout>}
      {results === null ? (
        <ActionBar
          primary={
            <Button busy={sending} disabled={sendable.length + aligned.length === 0} onClick={() => void confirm()}>
              {sending ? c("sd.sending") : sendable.length > 0 ? fill(c("sd.send"), { count: String(sendable.length) }) : fill(c("sd.markAligned"), { count: String(aligned.length) })}
            </Button>
          }
        />
      ) : (
        <>
          <p className={styles["note"]} role="status">{fill(c("sd.done.summary"), { sent: String(sentCount), failed: String(results.length - sentCount) })}</p>
          <ActionBar primary={<Button variant="tonal" onClick={() => setAttempt((n) => n + 1)}>{c("sd.again")}</Button>} />
        </>
      )}
      <p className={styles["note"]}>{c("sd.safety")}</p>
    </div>
  );
}
