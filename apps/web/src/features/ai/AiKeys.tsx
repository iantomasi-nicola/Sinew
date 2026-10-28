import { Button, Field } from "@sinew/ui";
import { useLocation } from "react-router";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Disclosure } from "../../components/Disclosure";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import styles from "./Ai.module.css";
import { useAiClient } from "./AiClientContext";
import { aiErrorKey, AI_MESSAGES } from "./messages";
import { AI_PROVIDER_INFO, cleanKey, maskKey, type AiProviderId } from "./services";

/** Where the keys can be managed: the id of the section in Settings, so the Photo button can link straight to it. */
export const AI_KEYS_PATH = "/settings#ai-keys";

/** Settings › AI keys: enter, see (masked), test and delete the key of each service. The key never leaves the device. */
export function AiKeys() {
  const t = useCatalog(AI_MESSAGES);
  const box = useRef<HTMLDivElement>(null);
  const { hash } = useLocation();
  // A link to «/settings#ai-keys» (from the Photo button) opens the closed section and brings it into view.
  useEffect(() => {
    if (hash !== "#ai-keys") return;
    const details = box.current?.querySelector("details");
    if (details === null || details === undefined) return;
    details.open = true;
    if (typeof details.scrollIntoView === "function") details.scrollIntoView({ block: "start" });
  }, [hash]);
  return (
    <div id="ai-keys" ref={box}>
      <Disclosure title={t("keys.title")}>
        <WithRuntime>{(runtime) => <KeysBody runtime={runtime} />}</WithRuntime>
      </Disclosure>
    </div>
  );
}

function KeysBody({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(AI_MESSAGES);
  return (
    <div className={styles["stack"]}>
      <p className={styles["lead"]}>{t("keys.lead")}</p>
      <p className={styles["hint"]}>{t("keys.privacy")}</p>
      <ProviderKey runtime={runtime} provider="gemini" />
    </div>
  );
}

type Check = { readonly state: "idle" } | { readonly state: "testing" } | { readonly state: "ok" } | { readonly state: "failed"; readonly text: string };

function ProviderKey({ runtime, provider }: { readonly runtime: AppRuntime; readonly provider: AiProviderId }) {
  const t = useCatalog(AI_MESSAGES);
  const client = useAiClient(runtime);
  const info = AI_PROVIDER_INFO[provider];
  const headingId = useId();
  const [saved, setSaved] = useState<string | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [check, setCheck] = useState<Check>({ state: "idle" });

  const load = useCallback(async (): Promise<void> => {
    try {
      const secrets = await runtime.data.store.secrets();
      const key = secrets[info.secret];
      setSaved(typeof key === "string" && key.trim() !== "" ? key : null);
      setUnreadable(false);
    } catch {
      setUnreadable(true);
    }
    setLoaded(true);
  }, [runtime, info.secret]);

  useEffect(() => {
    void load();
  }, [load]);

  async function save(): Promise<void> {
    const key = cleanKey(typed);
    setNotice(null);
    setCheck({ state: "idle" });
    if (key === null) {
      setProblem(t("keys.invalid"));
      return;
    }
    try {
      await runtime.data.store.setSecret(info.secret, key);
    } catch {
      setProblem(t("keys.saveFailed"));
      return;
    }
    setProblem(null);
    setTyped("");
    setReplacing(false);
    setNotice(t("keys.saved"));
    await load();
  }

  async function remove(): Promise<void> {
    setCheck({ state: "idle" });
    try {
      await runtime.data.store.deleteSecret(info.secret);
    } catch {
      setProblem(t("keys.saveFailed"));
      return;
    }
    setProblem(null);
    setNotice(t("keys.deleted"));
    await load();
  }

  async function test(): Promise<void> {
    setCheck({ state: "testing" });
    setNotice(null);
    const result = await client.check(provider);
    setCheck(result.ok ? { state: "ok" } : { state: "failed", text: t(aiErrorKey(result.error)) });
  }

  if (!loaded) return <p className={styles["lead"]}>{t("keys.testing")}</p>;
  const hasKey = saved !== null;
  const showForm = !hasKey || replacing;

  return (
    <section className={styles["stack"]} aria-labelledby={headingId}>
      <h3 id={headingId} className={styles["heading"]}>
        {t("keys.gemini")}
      </h3>
      <p className={styles["hint"]}>{t("keys.geminiHint")}</p>
      <a className={styles["linkButton"]} href={info.keyPage} target="_blank" rel="noreferrer noopener">
        {t("keys.getKey")}
      </a>
      {unreadable && (
        <p className={styles["problem"]} role="alert">
          {t("keys.loadFailed")}
        </p>
      )}
      {saved === null ? (
        <p className={styles["lead"]}>{t("keys.none")}</p>
      ) : (
        <p className={styles["lead"]}>
          {t("keys.current")}: <span className={styles["key"]}>{maskKey(saved)}</span>
        </p>
      )}
      {showForm && (
        <div className={styles["stack"]}>
          <Field
            label={t("keys.field")}
            name={`${provider}-key`}
            type="password"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            value={typed}
            onChange={(event) => setTyped(event.target.value)}
            {...(problem === null ? {} : { error: problem })}
          />
          <div className={styles["row"]}>
            <Button onClick={() => void save()}>{t("keys.save")}</Button>
          </div>
        </div>
      )}
      {hasKey && !showForm && (
        <div className={styles["row"]}>
          <Button variant="tonal" busy={check.state === "testing"} onClick={() => void test()}>
            {check.state === "testing" ? t("keys.testing") : t("keys.test")}
          </Button>
          <Button variant="tonal" onClick={() => setReplacing(true)}>
            {t("keys.replace")}
          </Button>
          <Button variant="text" onClick={() => void remove()}>
            {t("keys.delete")}
          </Button>
        </div>
      )}
      <div role="status" aria-live="polite">
        {notice !== null && <p className={styles["ok"]}>{notice}</p>}
        {check.state === "ok" && <p className={styles["ok"]}>{t("keys.testOk")}</p>}
        {check.state === "failed" && <p className={styles["problem"]}>{check.text}</p>}
      </div>
    </section>
  );
}
