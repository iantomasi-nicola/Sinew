import { ActionBar, Button, buttonClassName, Card, Field, PageHeader } from "@sinew/ui";
import { useState } from "react";
import { Link } from "react-router";
import { BackLink } from "../../components/BackLink";
import { useSyncSnapshot } from "../../data/AppData";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { deleteAccount, type DeleteProblem } from "./delete";
import styles from "./DeleteAccount.module.css";
import { DELETE_MESSAGES } from "./messages";

type Step = "warn" | "confirm" | "busy" | "done";

/** `/settings/delete-account` — two steps (what happens, then the word typed) before the cloud account is deleted in one call. */
export function DeleteAccount() {
  const t = useCatalog(DELETE_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/account">{t("del.back")}</BackLink>} title={t("del.title")} subtitle={t("del.lead")} />
      <WithRuntime>{(runtime) => <Body runtime={runtime} />}</WithRuntime>
    </>
  );
}

function Body({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(DELETE_MESSAGES);
  const snapshot = useSyncSnapshot(runtime);
  const [step, setStep] = useState<Step>("warn");
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<DeleteProblem | null>(null);
  const functions = runtime.sync.functionsClient();

  if (step === "done") {
    return (
      <Card>
        <div className={styles["stack"]}>
          <h2 className={styles["heading"]}>{t("del.doneTitle")}</h2>
          <p className={styles["lead"]} role="status">
            {t("del.doneBody")}
          </p>
          <ActionBar primary={<Link className={buttonClassName("filled")} to="/">{t("del.doneHome")}</Link>} />
        </div>
      </Card>
    );
  }
  if (!snapshot.configured || functions === null) {
    return (
      <Card>
        <p className={styles["lead"]} role="status">
          {t("del.notLinked")}
        </p>
        <ActionBar primary={<Link className={buttonClassName("tonal")} to="/account">{t("del.toAccount")}</Link>} />
      </Card>
    );
  }

  const word = t("del.word");
  async function run(): Promise<void> {
    if (functions === null || typed.trim().toLocaleUpperCase() !== word) return;
    setProblem(null);
    setStep("busy");
    const result = await deleteAccount(functions);
    if (!result.ok) {
      setProblem(result.error);
      setStep("confirm");
      return;
    }
    // The session no longer exists on the server: leave it. The local data is not touched.
    await runtime.sync.signOut();
    setStep("done");
  }

  const ready = typed.trim().toLocaleUpperCase() === word && navigator.onLine;
  return (
    <Card>
      <div className={styles["stack"]}>
        <h2 className={styles["heading"]}>{t("del.warnTitle")}</h2>
        <p className={styles["lead"]}>{t("del.warnCloud")}</p>
        <p className={styles["lead"]}>{t("del.warnLocal")}</p>
        <p className={styles["lead"]}>{t("del.warnOther")}</p>
        {step === "warn" ? (
          <ActionBar
            primary={<Button onClick={() => setStep("confirm")}>{t("del.continue")}</Button>}
            tertiary={
              <Link className={buttonClassName("text")} to="/account">
                {t("del.cancel")}
              </Link>
            }
          />
        ) : (
          <form
            className={styles["stack"]}
            onSubmit={(event) => {
              event.preventDefault();
              if (ready) void run();
            }}
          >
            <h2 className={styles["heading"]}>{t("del.confirmTitle")}</h2>
            <p className={styles["lead"]}>{t("del.confirmBody")}</p>
            <Field label={t("del.fieldLabel")} name="confirm-word" autoComplete="off" autoCapitalize="characters" value={typed} onChange={(event) => setTyped(event.target.value)} />
            {problem !== null && (
              <p className={styles["problem"]} role="alert">
                {t(`del.err.${problem}`)}
              </p>
            )}
            {!navigator.onLine && (
              <p className={styles["lead"]} role="status">
                {t("del.offline")}
              </p>
            )}
            <ActionBar
              destructive={
                <Button variant="danger" busy={step === "busy"} disabled={!ready} onClick={() => void run()}>
                  {step === "busy" ? t("del.busy") : t("del.go")}
                </Button>
              }
              tertiary={
                <Button
                  variant="text"
                  onClick={() => {
                    setStep("warn");
                    setTyped("");
                    setProblem(null);
                  }}
                >
                  {t("del.cancel")}
                </Button>
              }
            />
          </form>
        )}
      </div>
    </Card>
  );
}
