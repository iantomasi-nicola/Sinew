import { requestPersistentStorage } from "@sinew/data";
import { Button, Card, EmptyState, Field } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { Disclosure } from "../components/Disclosure";
import { useSyncSnapshot } from "../data/AppData";
import { indicatorKind } from "../data/indicator";
import { WithRuntime } from "../data/Ready";
import type { AppRuntime, SyncSnapshot } from "../data/types";
import { useCatalog } from "../i18n/catalog";
import { DATA_MESSAGES, failureKey, type DataKey } from "../i18n/data-messages";
import { useLocale, useT } from "../i18n/LocaleProvider";
import type { MessageKey } from "../i18n/messages";
import styles from "./Account.module.css";
import page from "./Page.module.css";

/** Account and sync status, and the way into the first link. The state itself is explained by the words, never by colour alone. */
export function Account() {
  const t = useCatalog(DATA_MESSAGES);
  return (
    <>
      <h1 className={page["title"]}>{t("account.title")}</h1>
      <WithRuntime>{(runtime) => <AccountBody runtime={runtime} />}</WithRuntime>
    </>
  );
}

function AccountBody({ runtime }: { readonly runtime: AppRuntime }) {
  const snapshot = useSyncSnapshot(runtime);
  if (!snapshot.configured) return <LocalOnly />;
  if (snapshot.auth === "checking") return <Checking />;
  if (snapshot.auth === "signed-out") return <SignIn runtime={runtime} snapshot={snapshot} />;
  return <SignedIn runtime={runtime} snapshot={snapshot} />;
}

function Checking() {
  const t = useCatalog(DATA_MESSAGES);
  return (
    <p className={page["lead"]} role="status">
      {t("account.checking")}
    </p>
  );
}

function LocalOnly() {
  const t = useCatalog(DATA_MESSAGES);
  return (
    <EmptyState
      title={t("account.localTitle")}
      action={
        <Link to="/settings" className={styles["link"]}>
          {t("account.openSettings")}
        </Link>
      }
    >
      {t("account.localBody")}
    </EmptyState>
  );
}

function SignIn({ runtime, snapshot }: { readonly runtime: AppRuntime; readonly snapshot: SyncSnapshot }) {
  const t = useCatalog(DATA_MESSAGES);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<DataKey | null>(null);

  async function submit(): Promise<void> {
    if (snapshot.busy) return;
    if (email.trim() === "" || password === "") {
      setProblem("account.signInMissing");
      return;
    }
    setProblem(null);
    const result = await runtime.sync.signIn(email.trim(), password);
    if (result.ok) {
      setPassword("");
      // A tap is the right moment to ask the browser to keep the data: some browsers show a prompt.
      void requestPersistentStorage(runtime.storage);
    } else {
      setProblem(failureKey(result.error.code));
    }
  }

  return (
    <>
      <Card>
        <form
          className={page["stack"]}
          onSubmit={(event) => event.preventDefault()}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void submit();
            }
          }}
        >
          <h2 className={page["lead"]}>{t("account.signInTitle")}</h2>
          <p className={page["lead"]}>{t("account.signInBody")}</p>
          <Field label={t("account.email")} type="email" name="email" autoComplete="username" inputMode="email" value={email} onChange={(event) => setEmail(event.target.value)} />
          <Field
            label={t("account.password")}
            type="password"
            name="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            {...(problem === null ? {} : { error: t(problem) })}
          />
          <div className={styles["row"]}>
            <Button busy={snapshot.busy} onClick={() => void submit()}>
              {snapshot.busy ? t("account.signInBusy") : t("account.signIn")}
            </Button>
          </div>
        </form>
      </Card>
      <Disclosure title={t("account.whyTitle")}>
        <p className={page["lead"]}>{t("account.whyBody")}</p>
      </Disclosure>
    </>
  );
}

function SignedIn({ runtime, snapshot }: { readonly runtime: AppRuntime; readonly snapshot: SyncSnapshot }) {
  const t = useCatalog(DATA_MESSAGES);
  const [undone, setUndone] = useState(false);
  const linked = snapshot.link === "linked" || snapshot.link === "synced";
  return (
    <>
      <Card>
        <div className={page["stack"]}>
          <h2 className={page["lead"]}>{t("account.signedInTitle")}</h2>
          <p className={page["lead"]}>
            {t("account.signedInAs")} <strong className={styles["email"]}>{snapshot.email}</strong>
          </p>
          <div className={styles["row"]}>
            <Button variant="tonal" busy={snapshot.busy} onClick={() => void runtime.sync.signOut()}>
              {t("account.signOut")}
            </Button>
          </div>
          <p className={page["lead"]}>{t("account.signOutHint")}</p>
        </div>
      </Card>
      {linked ? <SyncCard runtime={runtime} snapshot={snapshot} onUndone={() => setUndone(true)} /> : <LinkCard />}
      {undone && !linked && (
        <p className={page["lead"]} role="status">
          {t("account.undone")}
        </p>
      )}
      <Disclosure title={t("account.whyTitle")}>
        <p className={page["lead"]}>{t("account.whyBody")}</p>
      </Disclosure>
    </>
  );
}

function LinkCard() {
  const t = useCatalog(DATA_MESSAGES);
  const navigate = useNavigate();
  return (
    <Card>
      <div className={page["stack"]}>
        <h2 className={page["lead"]}>{t("account.linkTitle")}</h2>
        <p className={page["lead"]}>{t("account.linkBody")}</p>
        <div className={styles["row"]}>
          <Button onClick={() => void navigate("/account/link")}>{t("account.linkAction")}</Button>
        </div>
      </div>
    </Card>
  );
}

function SyncCard({ runtime, snapshot, onUndone }: { readonly runtime: AppRuntime; readonly snapshot: SyncSnapshot; readonly onUndone: () => void }) {
  const t = useCatalog(DATA_MESSAGES);
  const core = useT();
  const { locale } = useLocale();
  const [confirmingUndo, setConfirmingUndo] = useState(false);
  const { engine, applied } = snapshot;
  const kind = indicatorKind({ phase: "ready", runtime }, snapshot);
  const syncing = engine?.state === "syncing";
  const when = engine?.state === "idle" && engine.lastSyncedAt !== null ? new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(engine.lastSyncedAt) : null;
  const failure = engine?.state === "error" ? failureKey(engine.failure.code) : engine?.state === "offline" ? "err.network" : null;
  const appliedText = applied === null ? null : applied.choice === "merge" ? "account.appliedMerge" : applied.choice === "use-cloud" ? "account.appliedCloud" : "account.appliedLocal";

  async function undo(): Promise<void> {
    const result = await runtime.sync.undoLink();
    setConfirmingUndo(false);
    if (result.ok) onUndone();
  }

  return (
    <>
      <Card>
        <div className={page["stack"]}>
          <h2 className={page["lead"]}>{t("account.syncTitle")}</h2>
          <p className={styles["state"]} role="status">
            {core(`sync.${kind}` satisfies MessageKey)}
          </p>
          {failure !== null && (
            <p className={page["lead"]} role={engine?.state === "error" ? "alert" : undefined}>
              {t(failure)} {engine?.state === "offline" && t("account.retryLater")}
            </p>
          )}
          <dl className={styles["facts"]}>
            <dt>{t("account.lastSync")}</dt>
            <dd>{when ?? t("account.never")}</dd>
            {engine !== null && engine.pending > 0 && (
              <>
                <dt>{t("account.pendingLabel")}</dt>
                <dd>{engine.pending}</dd>
              </>
            )}
          </dl>
          <div className={styles["row"]}>
            <Button variant="tonal" busy={syncing} onClick={() => void runtime.sync.syncNow()}>
              {syncing ? t("account.syncBusy") : t("account.syncNow")}
            </Button>
          </div>
        </div>
      </Card>
      {appliedText !== null && applied !== null && (
        <Card>
          <div className={page["stack"]}>
            <h2 className={page["lead"]}>{t("account.appliedTitle")}</h2>
            <p className={page["lead"]}>{t(appliedText)}</p>
            {applied.syncFailure !== null && <p className={page["lead"]}>{t("account.appliedSyncFailed")}</p>}
            {confirmingUndo ? (
              <div className={styles["row"]}>
                <Button busy={snapshot.busy} onClick={() => void undo()}>
                  {t("account.undoConfirm")}
                </Button>
                <Button variant="text" onClick={() => setConfirmingUndo(false)}>
                  {t("account.cancel")}
                </Button>
              </div>
            ) : (
              <div className={styles["row"]}>
                <Button variant="tonal" onClick={() => setConfirmingUndo(true)}>
                  {t("account.undo")}
                </Button>
              </div>
            )}
            <p className={page["lead"]}>{t("account.undoHint")}</p>
          </div>
        </Card>
      )}
    </>
  );
}
