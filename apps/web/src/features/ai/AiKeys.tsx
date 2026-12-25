import { ActionBar, Button, buttonClassName, Disclosure, Facts, Field, Section, Snackbar } from "@sinew/ui";
import { useLocation } from "react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import styles from "./Ai.module.css";
import { useAiClient } from "./AiClientContext";
import { aiHostsClosed, guardAiHosts } from "../../security/ai-host";
import { REFERENCE_MESSAGES } from "../foods/reference/messages";
import { useReferenceClient } from "../foods/reference/ReferenceClientContext";
import { FDC_KEY_PAGE, FDC_SECRET, referenceErrorKey } from "../foods/reference/usda";
import { aiErrorKey, AI_MESSAGES } from "./messages";
import { AI_PROVIDER_INFO, cleanKey, maskKey } from "./services";

/** Where the keys can be managed: the id of the section in Settings, so the Photo button can link straight to it. */
export const AI_KEYS_PATH = "/settings#ai-keys";

/** Says «saved» after the page has started again to open the host of the service (see security/ai-host.ts). */
const RESTARTED = "sinew.ai-keys.saved";

function restartWithKeysOpen(id: string): void {
  sessionStorage.setItem(RESTARTED, id);
  window.history.replaceState(window.history.state, "", AI_KEYS_PATH);
  window.location.reload();
}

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
      <p className={styles["note"]}>{t("keys.lead")}</p>
      <p className={styles["note"]}>{t("keys.privacy")}</p>
      <GeminiKey runtime={runtime} />
      <FdcKey runtime={runtime} />
    </div>
  );
}

type Check = { readonly state: "idle" } | { readonly state: "testing" } | { readonly state: "ok" } | { readonly state: "failed"; readonly text: string };

function GeminiKey({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(AI_MESSAGES);
  const client = useAiClient(runtime);
  const info = AI_PROVIDER_INFO.gemini;
  return (
    <KeyBlock
      runtime={runtime}
      id="gemini"
      secret={info.secret}
      title={t("keys.gemini")}
      hint={t("keys.geminiHint")}
      keyPage={info.keyPage}
      getKey={t("keys.getKey")}
      fieldLabel={t("keys.field")}
      saveLabel={t("keys.save")}
      needsHost
      test={async () => {
        const result = await client.check("gemini");
        return result.ok ? null : t(aiErrorKey(result.error));
      }}
    />
  );
}

/** The free key of USDA FoodData Central (api.data.gov). Without it the shared trial key is used, with its low limits. */
function FdcKey({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(AI_MESSAGES);
  const tr = useCatalog(REFERENCE_MESSAGES);
  const reference = useReferenceClient(runtime);
  return (
    <KeyBlock
      runtime={runtime}
      id="fdc"
      secret={FDC_SECRET}
      title={t("keys.fdc")}
      hint={t("keys.fdcHint")}
      keyPage={FDC_KEY_PAGE}
      getKey={t("keys.fdcGet")}
      fieldLabel={t("keys.fdcField")}
      saveLabel={t("keys.fdcSave")}
      test={async () => {
        const result = await reference.search("apple");
        return result.ok ? null : `${tr(referenceErrorKey(result.error))}${result.error.detail === undefined ? "" : ` (${result.error.detail})`}`;
      }}
    />
  );
}

interface KeyBlockProps {
  readonly runtime: AppRuntime;
  readonly id: string;
  /** Name of the device secret that holds the key. */
  readonly secret: string;
  readonly title: string;
  readonly hint: string;
  readonly keyPage: string;
  readonly getKey: string;
  readonly fieldLabel: string;
  readonly saveLabel: string;
  /** The host of this service is closed while there is no key (security/ai-host.ts). */
  readonly needsHost?: boolean;
  /** Tries the saved key; `null` when it works, otherwise the one line to show. */
  readonly test: () => Promise<string | null>;
}

function KeyBlock({ runtime, id, secret, title, hint, keyPage, getKey, fieldLabel, saveLabel, needsHost = false, test: tryKey }: KeyBlockProps) {
  const t = useCatalog(AI_MESSAGES);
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
      const key = secrets[secret];
      setSaved(typeof key === "string" && key.trim() !== "" ? key : null);
      setUnreadable(false);
    } catch {
      setUnreadable(true);
    }
    setLoaded(true);
  }, [runtime, secret]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (sessionStorage.getItem(RESTARTED) !== id) return;
    sessionStorage.removeItem(RESTARTED);
    setNotice(t("keys.saved"));
  }, [id, t]);

  async function save(): Promise<void> {
    const key = cleanKey(typed);
    setNotice(null);
    setCheck({ state: "idle" });
    if (key === null) {
      setProblem(t("keys.invalid"));
      return;
    }
    try {
      await runtime.data.store.setSecret(secret, key);
    } catch {
      setProblem(t("keys.saveFailed"));
      return;
    }
    if (needsHost && aiHostsClosed(document)) {
      restartWithKeysOpen(id);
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
      await runtime.data.store.deleteSecret(secret);
    } catch {
      setProblem(t("keys.saveFailed"));
      return;
    }
    if (needsHost) await guardAiHosts(runtime);
    setProblem(null);
    setNotice(t("keys.deleted"));
    await load();
  }

  async function test(): Promise<void> {
    setCheck({ state: "testing" });
    setNotice(null);
    const failure = await tryKey();
    setCheck(failure === null ? { state: "ok" } : { state: "failed", text: failure });
  }

  if (!loaded) return <p className={styles["note"]}>{t("keys.testing")}</p>;
  const hasKey = saved !== null;
  const showForm = !hasKey || replacing;
  const status = notice ?? (check.state === "ok" ? t("keys.testOk") : null);

  return (
    <Section title={title} description={hint}>
      <div className={styles["stack"]}>
        <a className={`${buttonClassName("text")} ${styles["link"]}`} href={keyPage} target="_blank" rel="noreferrer noopener">
          {getKey}
        </a>
        {unreadable && (
          <p className={styles["problem"]} role="alert">
            {t("keys.loadFailed")}
          </p>
        )}
        {saved === null ? <p className={styles["note"]}>{t("keys.none")}</p> : <Facts items={[{ label: t("keys.current"), value: <span className={styles["key"]}>{maskKey(saved)}</span> }]} />}
        {showForm && (
          <form
            className={styles["stack"]}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <Field
              label={fieldLabel}
              name={`${id}-key`}
              type="password"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={typed}
              onChange={(event) => setTyped(event.target.value)}
              {...(problem === null ? {} : { error: problem })}
            />
            <ActionBar
              primary={<Button type="submit" variant="tonal">{saveLabel}</Button>}
              {...(hasKey
                ? {
                    tertiary: (
                      <Button
                        variant="text"
                        onClick={() => {
                          setReplacing(false);
                          setTyped("");
                          setProblem(null);
                        }}
                      >
                        {t("keys.cancel")}
                      </Button>
                    ),
                  }
                : {})}
            />
          </form>
        )}
        {hasKey && !showForm && (
          <ActionBar
            primary={
              <Button busy={check.state === "testing"} onClick={() => void test()}>
                {check.state === "testing" ? t("keys.testing") : t("keys.test")}
              </Button>
            }
            secondary={
              <Button variant="tonal" onClick={() => setReplacing(true)}>
                {t("keys.replace")}
              </Button>
            }
            destructive={
              <Button variant="danger" className={styles["flush"]} onClick={() => void remove()}>
                {t("keys.delete")}
              </Button>
            }
          />
        )}
        {(status !== null || check.state === "failed") && (
          <Snackbar
            error={check.state === "failed"}
            action={
              <Button
                variant="text"
                onClick={() => {
                  setNotice(null);
                  setCheck({ state: "idle" });
                }}
              >
                {t("keys.dismiss")}
              </Button>
            }
          >
            {check.state === "failed" ? check.text : status}
          </Snackbar>
        )}
      </div>
    </Section>
  );
}
