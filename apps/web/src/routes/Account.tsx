import { requestPersistentStorage } from "@sinew/data";
import { ActionBar, Button, buttonClassName, Card, Disclosure, EmptyState, Facts, Field, PageHeader } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { useSyncSnapshot } from "../data/AppData";
import { BackLink } from "../components/BackLink";
import { indicatorKind } from "../data/indicator";
import { WithRuntime } from "../data/Ready";
import type { AppRuntime, SyncSnapshot } from "../data/types";
import { useCatalog } from "../i18n/catalog";
import { DATA_MESSAGES, failureKey, type DataKey } from "../i18n/data-messages";
import { useLocale, useT } from "../i18n/LocaleProvider";
import styles from "./Account.module.css";
import page from "./Page.module.css";
import { dateTimeFormat } from "../i18n/intl";

/** Account and sync status, and the way into the first link. The state itself is explained by the words, never by colour alone. */
export function Account() {
  const t = useCatalog(DATA_MESSAGES);
  const shell = useT();
  return (
    <>
      <PageHeader back={<BackLink to="/more">{shell("nav.more")}</BackLink>} title={t("account.title")} />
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
  const navigate = useNavigate();
  return (
    <EmptyState
      title={t("account.localTitle")}
      action={
        <Button variant="tonal" onClick={() => void navigate("/settings")}>
          {t("account.openSettings")}
        </Button>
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
          <h2 className={page["heading"]}>{t("account.signInTitle")}</h2>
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
          <ActionBar
            primary={
              <Button busy={snapshot.busy} onClick={() => void submit()}>
                {snapshot.busy ? t("account.signInBusy") : t("account.signIn")}
              </Button>
            }
          />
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
          <h2 className={page["heading"]}>{t("account.signedInTitle")}</h2>
          <p className={page["lead"]}>
            {t("account.signedInAs")} <strong className={styles["email"]}>{snapshot.email}</strong>
          </p>
          <ActionBar
            secondary={
              <Button variant="tonal" busy={snapshot.busy} onClick={() => void runtime.sync.signOut()}>
                {t("account.signOut")}
              </Button>
            }
          />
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
      <Disclosure title={t("account.deleteTitle")}>
        <p className={page["lead"]}>{t("account.deleteHint")}</p>
        <ActionBar
          secondary={
            <Link className={buttonClassName("tonal")} to="/settings/delete-account">
              {t("account.deleteAction")}
            </Link>
          }
        />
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
        <h2 className={page["heading"]}>{t("account.linkTitle")}</h2>
        <p className={page["lead"]}>{t("account.linkBody")}</p>
        <ActionBar primary={<Button onClick={() => void navigate("/account/link")}>{t("account.linkAction")}</Button>} />
      </div>
    </Card>
  );
}

function SyncCard({ runtime, snapshot, onUndone }: { readonly runtime: AppRuntime; readonly snapshot: SyncSnapshot; readonly onUndone: () => void }) {
  const t = useCatalog(DATA_MESSAGES);
  const { locale } = useLocale();
  const [confirmingUndo, setConfirmingUndo] = useState(false);
  const { engine, applied } = snapshot;
  const kind = indicatorKind({ phase: "ready", runtime }, snapshot);
  const syncing = engine?.state === "syncing";
  const when = snapshot.lastSyncedAt === null ? null : dateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(snapshot.lastSyncedAt);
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
          <h2 className={page["heading"]}>{t("account.syncTitle")}</h2>
          <p className={styles["state"]} role="status">
            {t(`sync.${kind}`)}
          </p>
          {failure !== null && (
            <p className={page["lead"]} role={engine?.state === "error" ? "alert" : undefined}>
              {t(failure)} {engine?.state === "offline" && t("account.retryLater")}
            </p>
          )}
          <Facts
            items={[
              { label: t("account.lastSync"), value: when ?? t("account.never") },
              ...(engine !== null && engine.pending > 0 ? [{ label: t("account.pendingLabel"), value: engine.pending }] : []),
            ]}
          />
          <ActionBar
            secondary={
              <Button variant="tonal" busy={syncing} onClick={() => void runtime.sync.syncNow()}>
                {syncing ? t("account.syncBusy") : t("account.syncNow")}
              </Button>
            }
          />
        </div>
      </Card>
      {appliedText !== null && applied !== null && (
        <Card>
          <div className={page["stack"]}>
            <h2 className={page["heading"]}>{t("account.appliedTitle")}</h2>
            <p className={page["lead"]}>{t(appliedText)}</p>
            {applied.syncFailure !== null && <p className={page["lead"]}>{t("account.appliedSyncFailed")}</p>}
          </div>
        </Card>
      )}
      <Disclosure title={t("account.undoTitle")}>
        <p className={page["lead"]}>{t("account.undoHint")}</p>
        {confirmingUndo ? (
          <ActionBar
            primary={
              <Button busy={snapshot.busy} onClick={() => void undo()}>
                {t("account.undoConfirm")}
              </Button>
            }
            tertiary={
              <Button variant="text" onClick={() => setConfirmingUndo(false)}>
                {t("account.cancel")}
              </Button>
            }
          />
        ) : (
          <ActionBar
            secondary={
              <Button variant="tonal" onClick={() => setConfirmingUndo(true)}>
                {t("account.undo")}
              </Button>
            }
          />
        )}
      </Disclosure>
    </>
  );
}
