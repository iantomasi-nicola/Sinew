import { ActionBar, Button, buttonClassName, Card, Disclosure, ErrorState, Field, PageHeader, Select, Skeleton, Switch } from "@sinew/ui";
import { useId, useState } from "react";
import { useNavigate } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { cleanApiKey, cleanAthleteId, deleteCredentials, maskKey, saveCredentials, type IcuCredentials } from "./credentials";
import { todayIso } from "./dates";
import { fill } from "./format";
import { useIcuClient } from "./IcuClientContext";
import styles from "./Icu.module.css";
import { ICU_MESSAGES, type IcuKey } from "./messages";
import { PAST_DAY_CHOICES, updateIcuState } from "./state";
import { SessionDoorsList } from "./SessionDoors";
import { useCredentials, useIcuStatus, useSyncNow } from "./useIcu";
import { useSessions } from "./useSessions";

const SETTINGS_URL = "https://intervals.icu/settings";

/** `/intervals/connect` — enter, test and delete the athlete ID and the API key; they never leave this device. */
export function Connect() {
  const t = useCatalog(ICU_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/intervals">{t("icu.back")}</BackLink>} title={t("connect.title")} subtitle={t("connect.lead")} />
      <WithRuntime>{(runtime) => <ConnectBody runtime={runtime} />}</WithRuntime>
    </>
  );
}

type Check = { readonly state: "idle" } | { readonly state: "testing" } | { readonly state: "ok" } | { readonly state: "failed"; readonly key: IcuKey };

function ConnectBody({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(ICU_MESSAGES);
  const client = useIcuClient();
  const navigate = useNavigate();
  const syncNow = useSyncNow(runtime);
  const { state: saved, reload } = useCredentials(runtime);
  const { state } = useIcuStatus();
  const shared = useSessions(runtime);
  const pastId = useId();
  const [athlete, setAthlete] = useState("");
  const [key, setKey] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [problems, setProblems] = useState<{ readonly athlete?: string; readonly key?: string; readonly general?: string }>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [check, setCheck] = useState<Check>({ state: "idle" });

  if (saved.phase === "loading" || shared.status === "loading") return <Skeleton height="12rem" />;
  if (saved.phase === "unreadable") return <ErrorState title={t("connect.loadFailed")} />;
  const credentials = saved.credentials;
  const showForm = credentials === null || replacing;

  async function save(): Promise<void> {
    const athleteId = cleanAthleteId(athlete);
    const apiKey = cleanApiKey(key);
    if (athleteId === null || apiKey === null) {
      setProblems({ ...(athleteId === null ? { athlete: t("connect.invalidAthlete") } : {}), ...(apiKey === null ? { key: t("connect.invalidKey") } : {}) });
      return;
    }
    try {
      await saveCredentials(runtime.data.store, { athleteId, apiKey });
    } catch {
      setProblems({ general: t("connect.saveFailed") });
      return;
    }
    setProblems({});
    setAthlete("");
    setKey("");
    setReplacing(false);
    setCheck({ state: "idle" });
    await reload();
    void syncNow();
    void navigate("/intervals");
  }

  async function test(current: IcuCredentials): Promise<void> {
    setCheck({ state: "testing" });
    setNotice(null);
    const answer = await client.check(current, todayIso(runtime.data.ctx.now()));
    setCheck(answer.ok ? { state: "ok" } : { state: "failed", key: `icu.error.${answer.error.kind}` });
  }

  async function remove(): Promise<void> {
    try {
      await deleteCredentials(runtime.data.store);
    } catch {
      setProblems({ general: t("connect.saveFailed") });
      return;
    }
    setProblems({});
    setCheck({ state: "idle" });
    setNotice(t("connect.removed"));
    await reload();
  }

  return (
    <div className={styles["form"]}>
      <Card>
        <div className={styles["stack"]}>
          {credentials !== null && !replacing && (
            <div className={styles["stack"]}>
              <p className={styles["lead"]}>{fill(t("connect.current"), { athlete: credentials.athleteId })}</p>
              <p className={styles["lead"]}>
                {t("connect.keySaved")}: <span className={styles["key"]}>{maskKey(credentials.apiKey)}</span>
              </p>
            </div>
          )}
          {showForm && (
            <form className={styles["stack"]} onSubmit={(event) => event.preventDefault()}>
              <Field label={t("connect.athlete")} name="athlete" autoComplete="off" autoCapitalize="off" spellCheck={false} value={athlete} onChange={(e) => setAthlete(e.target.value)} {...(problems.athlete === undefined ? {} : { error: problems.athlete })} />
              <Field label={t("connect.key")} name="key" type="password" autoComplete="off" autoCapitalize="off" spellCheck={false} value={key} onChange={(e) => setKey(e.target.value)} {...(problems.key === undefined ? {} : { error: problems.key })} />
              <ActionBar primary={<Button onClick={() => void save()}>{t("connect.save")}</Button>} />
              <Disclosure flush title={t("connect.where")}>
                <div className={styles["stack"]}>
                  <p className={styles["note"]}>{t("connect.getKeyHint")}</p>
                  <div>
                    <a className={buttonClassName("tonal")} href={SETTINGS_URL} target="_blank" rel="noreferrer noopener">
                      {t("connect.getKey")}
                    </a>
                  </div>
                </div>
              </Disclosure>
            </form>
          )}
          {problems.general !== undefined && (
            <p className={styles["problem"]} role="alert">
              {problems.general}
            </p>
          )}
          {credentials !== null && !showForm && (
            <ActionBar
              primary={
                <Button busy={check.state === "testing"} onClick={() => void test(credentials)}>
                  {check.state === "testing" ? t("connect.testing") : t("connect.test")}
                </Button>
              }
              secondary={
                <Button variant="tonal" onClick={() => setReplacing(true)}>
                  {t("connect.replace")}
                </Button>
              }
              destructive={
                <Button variant="danger" className={styles["flush"]} onClick={() => void remove()}>
                  {t("connect.remove")}
                </Button>
              }
            />
          )}
          <p className={styles["note"]}>{t("connect.privacy")}</p>
          <div role="status" aria-live="polite">
            {notice !== null && <p className={styles["status"]}>{notice}</p>}
            {check.state === "ok" && <p className={styles["status"]}>{t("connect.testOk")}</p>}
            {check.state === "failed" && <p className={styles["problem"]}>{t(check.key)}</p>}
          </div>
        </div>
      </Card>
      <Card>
        <div className={styles["stack"]}>
          <Switch checked={state.importWeight} onChange={(checked) => updateIcuState({ importWeight: checked })}>
            {t("connect.weight")}
          </Switch>
          <p className={styles["note"]}>{t("connect.weightHint")}</p>
        </div>
      </Card>
      <Card>
        <div className={styles["stack"]}>
          <label className={styles["selectLabel"]} htmlFor={pastId}>
            {t("connect.past")}
          </label>
          <Select id={pastId} value={String(state.pastDays)} onChange={(event) => updateIcuState({ pastDays: Number(event.target.value) })}>
            {PAST_DAY_CHOICES.map((days) => (
              <option key={days} value={days}>
                {fill(t("connect.pastOption"), { days: String(days) })}
              </option>
            ))}
          </Select>
          <p className={styles["note"]}>{t("connect.pastHint")}</p>
        </div>
      </Card>
      {credentials !== null && shared.status === "ready" && <SessionDoorsList sessions={shared.sessions} />}
    </div>
  );
}
