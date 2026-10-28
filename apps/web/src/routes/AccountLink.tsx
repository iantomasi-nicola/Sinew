import type { LinkChoice, LinkError, LinkPreview } from "@sinew/sync";
import { ActionBar, Button, Card, ErrorState, PageHeader } from "@sinew/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router";
import { BackLink } from "../components/BackLink";
import { useSyncSnapshot } from "../data/AppData";
import { WithRuntime } from "../data/Ready";
import type { AppRuntime } from "../data/types";
import { useCatalog } from "../i18n/catalog";
import { DATA_MESSAGES, failureKey, type DataKey } from "../i18n/data-messages";
import { useT } from "../i18n/LocaleProvider";
import styles from "./Account.module.css";
import page from "./Page.module.css";

/** First access: what is here, what is in the cloud, and the three ways to join them. Nothing changes until a button is pressed. */
export function AccountLink() {
  const t = useCatalog(DATA_MESSAGES);
  const shell = useT();
  return (
    <>
      <PageHeader back={<BackLink to="/account">{shell("nav.account")}</BackLink>} title={t("link.title")} />
      <WithRuntime>{(runtime) => <LinkBody runtime={runtime} />}</WithRuntime>
    </>
  );
}

function LinkBody({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(DATA_MESSAGES);
  const snapshot = useSyncSnapshot(runtime);
  const navigate = useNavigate();
  const [error, setError] = useState<LinkError | null>(null);
  const [confirming, setConfirming] = useState<Exclude<LinkChoice, "merge"> | null>(null);
  const requested = useRef(false);
  const open = snapshot.link === "unlinked" || snapshot.link === "linking";

  const read = useCallback(async (): Promise<void> => {
    setError(null);
    const result = await runtime.sync.beginLink();
    if (!result.ok) setError(result.error);
  }, [runtime]);

  // Counting reads the cloud: it happens when the screen opens, once, and again only when asked.
  useEffect(() => {
    if (requested.current || snapshot.auth !== "signed-in" || !open) return;
    requested.current = true;
    void read();
  }, [read, snapshot.auth, open]);

  async function choose(choice: LinkChoice): Promise<void> {
    setError(null);
    const result = await runtime.sync.applyLink(choice, choice === "merge" || confirming === choice);
    if (result.ok) void navigate("/account", { replace: true });
    else setError(result.error);
  }

  if (!snapshot.configured || snapshot.auth === "signed-out") return <Navigate to="/account" replace />;
  if (snapshot.auth === "checking") return <p className={page["lead"]}>{t("account.checking")}</p>;
  if (!open) {
    return (
      <Card>
        <div className={page["stack"]}>
          <p className={page["lead"]}>{t("link.already")}</p>
          <Link to="/account">{t("link.back")}</Link>
        </div>
      </Card>
    );
  }
  if (error !== null && snapshot.preview === null) {
    return (
      <ErrorState
        title={t("link.readFailedTitle")}
        action={
          <Button variant="tonal" busy={snapshot.busy} onClick={() => void read()}>
            {t("link.retry")}
          </Button>
        }
      >
        {t(failureKey(error.code))}
      </ErrorState>
    );
  }
  if (snapshot.preview === null) {
    return (
      <p className={page["lead"]} role="status">
        {t("link.reading")}
      </p>
    );
  }
  return (
    <Preview
      preview={snapshot.preview}
      busy={snapshot.busy}
      confirming={confirming}
      problem={error === null ? null : failureKey(error.code)}
      onChoose={(choice) => void choose(choice)}
      onConfirm={setConfirming}
    />
  );
}

function recommendation(preview: LinkPreview): DataKey {
  const { local, cloud } = preview;
  if (local.records === 0 && cloud.records === 0) return "link.whyBothEmpty";
  if (local.records === 0) return "link.whyLocalEmpty";
  if (cloud.records === 0) return "link.whyCloudEmpty";
  return "link.whyBoth";
}

interface PreviewProps {
  readonly preview: LinkPreview;
  readonly busy: boolean;
  readonly confirming: Exclude<LinkChoice, "merge"> | null;
  readonly problem: DataKey | null;
  readonly onChoose: (choice: LinkChoice) => void;
  readonly onConfirm: (choice: Exclude<LinkChoice, "merge"> | null) => void;
}

function Preview({ preview, busy, confirming, problem, onChoose, onConfirm }: PreviewProps) {
  const t = useCatalog(DATA_MESSAGES);
  const cloudBlocked = preview.cloud.invalid > 0;
  return (
    <>
      <Card>
        <div className={page["stack"]}>
          <h2 className={page["heading"]}>{t("link.found")}</h2>
          <div className={styles["sides"]}>
            <div className={styles["side"]}>
              <p className={styles["sideTitle"]}>{t("link.here")}</p>
              <p className={styles["figure"]}>{preview.local.records}</p>
              <p className={styles["small"]}>
                {t("link.records")}
                {preview.local.pending > 0 && ` · ${preview.local.pending} ${t("link.notSent")}`}
              </p>
            </div>
            <div className={styles["side"]}>
              <p className={styles["sideTitle"]}>{t("link.cloud")}</p>
              <p className={styles["figure"]}>{preview.cloud.records}</p>
              <p className={styles["small"]}>{t("link.records")}</p>
            </div>
          </div>
          {preview.differing > 0 && (
            <p className={page["lead"]}>
              {preview.differing} {t("link.differing")}
            </p>
          )}
          {cloudBlocked && (
            <p className={page["lead"]} role="alert">
              {preview.cloud.invalid} {t("link.invalid")}
            </p>
          )}
        </div>
      </Card>
      <Card>
        <div className={page["stack"]}>
          <h2 className={page["heading"]}>{t("link.choose")}</h2>
          <div className={styles["options"]}>
            <div className={styles["option"]}>
              <span className={styles["recommended"]}>{t("link.recommended")}</span>
              <h3 className={styles["optionTitle"]}>{t("link.mergeTitle")}</h3>
              <p className={page["lead"]}>{t(recommendation(preview))}</p>
              <p className={page["lead"]}>{t("link.mergeBody")}</p>
              <ActionBar
                primary={
                  <Button busy={busy} onClick={() => onChoose("merge")}>
                    {busy ? t("link.working") : t("link.merge")}
                  </Button>
                }
              />
            </div>
            <Option
              title={t("link.cloudTitle")}
              body={t("link.cloudBody")}
              action={t("link.useCloud")}
              disabled={cloudBlocked}
              confirm={{ text: t("link.confirmCloud"), action: t("link.confirmCloudAction"), open: confirming === "use-cloud" }}
              busy={busy}
              onOpen={() => onConfirm("use-cloud")}
              onCancel={() => onConfirm(null)}
              onConfirm={() => onChoose("use-cloud")}
            />
            <Option
              title={t("link.localTitle")}
              body={t("link.localBody")}
              action={t("link.useLocal")}
              disabled={false}
              confirm={{ text: t("link.confirmLocal"), action: t("link.confirmLocalAction"), open: confirming === "use-local" }}
              busy={busy}
              onOpen={() => onConfirm("use-local")}
              onCancel={() => onConfirm(null)}
              onConfirm={() => onChoose("use-local")}
            />
          </div>
          {problem !== null && (
            <p className={page["lead"]} role="alert">
              {t(problem)}
            </p>
          )}
        </div>
      </Card>
    </>
  );
}

interface OptionProps {
  readonly title: string;
  readonly body: string;
  readonly action: string;
  readonly disabled: boolean;
  readonly confirm: { readonly text: string; readonly action: string; readonly open: boolean };
  readonly busy: boolean;
  readonly onOpen: () => void;
  readonly onCancel: () => void;
  readonly onConfirm: () => void;
}

/** A choice that replaces data: the first press only asks; the data changes after the second, explicit one. */
function Option({ title, body, action, disabled, confirm, busy, onOpen, onCancel, onConfirm }: OptionProps) {
  const t = useCatalog(DATA_MESSAGES);
  return (
    <div className={styles["option"]}>
      <h3 className={styles["optionTitle"]}>{title}</h3>
      <p className={page["lead"]}>{body}</p>
      {confirm.open ? (
        <div className={page["stack"]} role="group" aria-label={t("link.confirmTitle")}>
          <p className={styles["state"]}>{t("link.confirmTitle")}</p>
          <p className={page["lead"]}>{confirm.text}</p>
          <ActionBar
            destructive={
              <Button variant="danger" busy={busy} onClick={onConfirm}>
                {busy ? t("link.working") : confirm.action}
              </Button>
            }
            tertiary={
              <Button variant="text" onClick={onCancel}>
                {t("account.cancel")}
              </Button>
            }
          />
        </div>
      ) : (
        <ActionBar
          secondary={
            <Button variant="tonal" disabled={disabled} onClick={onOpen}>
              {action}
            </Button>
          }
        />
      )}
    </div>
  );
}
