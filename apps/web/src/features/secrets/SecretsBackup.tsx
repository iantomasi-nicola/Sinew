import { exportSecrets, importSecrets, type SecretsImportError } from "@sinew/data";
import { ActionBar, Button, Card, Disclosure, ErrorState, Facts, Field, PageHeader } from "@sinew/ui";
import { useEffect, useRef, useState } from "react";
import { BackLink } from "../../components/BackLink";
import { download } from "../../components/download";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale, useT } from "../../i18n/LocaleProvider";
import { numberFormat } from "../../i18n/intl";
import { readFileText } from "../../net/file-limits";
import page from "../../routes/Page.module.css";
import { SECRETS_MESSAGES, type SecretsKey } from "./messages";

export const MIN_PASSPHRASE = 8;

/** The words a person reads for each way opening the file can fail; the technical detail goes to the closed section. */
export function importErrorKey(error: SecretsImportError): SecretsKey {
  if (error.code === "wrong-passphrase-or-tampered") return "secrets.err.wrong";
  return error.code === "unsupported-version" ? "secrets.err.version" : "secrets.err.malformed";
}

/** The passphrase rules: what is wrong with a new passphrase and its repetition, or `null` when it can be used. */
export function passphraseProblem(passphrase: string, repeated: string): "secrets.err.empty" | "secrets.tooShort" | "secrets.mismatch" | null {
  if (passphrase.length === 0) return "secrets.err.empty";
  if ([...passphrase].length < MIN_PASSPHRASE) return "secrets.tooShort";
  return passphrase === repeated ? null : "secrets.mismatch";
}

export function SecretsBackup() {
  const t = useCatalog(SECRETS_MESSAGES);
  const shell = useT();
  return (
    <>
      <PageHeader back={<BackLink to="/settings">{shell("nav.settings")}</BackLink>} title={t("secrets.title")} subtitle={t("secrets.intro")} />
      <WithRuntime>{(runtime) => <Body runtime={runtime} />}</WithRuntime>
    </>
  );
}

function Body({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(SECRETS_MESSAGES);
  const { locale } = useLocale();
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    void runtime.data.store.secrets().then((all) => setCount(Object.keys(all).length));
  }, [runtime]);
  return (
    <div className={page["stack"]}>
      <Facts items={[{ label: t("secrets.have"), value: count === null ? "…" : numberFormat(locale).format(count) }]} />
      <ExportCard runtime={runtime} count={count} />
      <ImportCard runtime={runtime} onRestored={() => void runtime.data.store.secrets().then((all) => setCount(Object.keys(all).length))} />
    </div>
  );
}

function ExportCard({ runtime, count }: { readonly runtime: AppRuntime; readonly count: number | null }) {
  const t = useCatalog(SECRETS_MESSAGES);
  const [passphrase, setPassphrase] = useState("");
  const [repeated, setRepeated] = useState("");
  const [shown, setShown] = useState(false);
  const [state, setState] = useState<"idle" | "working" | "done" | "failed">("idle");
  const problem = passphraseProblem(passphrase, repeated);

  async function save(): Promise<void> {
    setShown(true);
    if (problem !== null) return;
    setState("working");
    try {
      const result = await exportSecrets(runtime.data.ctx, passphrase);
      if (!result.ok) {
        setState("failed");
        return;
      }
      download(result.value, `sinew-chiavi-${new Date(runtime.data.ctx.now()).toISOString().slice(0, 10)}.json`);
      setState("done");
    } catch {
      setState("failed");
    } finally {
      // The passphrase never outlives the action.
      setPassphrase("");
      setRepeated("");
      setShown(false);
    }
  }

  return (
    <Card>
      <form
        className={page["stack"]}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <h2 className={page["heading"]}>{t("secrets.exportTitle")}</h2>
        {count === 0 ? (
          <p className={page["lead"]}>{t("secrets.exportNone")}</p>
        ) : (
          <>
            <Field label={t("secrets.passphrase")} hint={t("secrets.passphraseHint")} type="password" autoComplete="new-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} {...(shown && problem === "secrets.tooShort" ? { error: t(problem) } : {})} />
            <Field label={t("secrets.confirm")} type="password" autoComplete="new-password" value={repeated} onChange={(e) => setRepeated(e.target.value)} {...(shown && (problem === "secrets.mismatch" || problem === "secrets.err.empty") ? { error: t(problem) } : {})} />
            <ActionBar
              primary={
                <Button type="submit" busy={state === "working"}>
                  {state === "working" ? t("secrets.exportBusy") : t("secrets.exportAction")}
                </Button>
              }
            />
          </>
        )}
        {(state === "done" || state === "failed") && (
          <p className={page["lead"]} role="status">
            {state === "done" ? t("secrets.exported") : t("secrets.exportFailed")}
          </p>
        )}
      </form>
    </Card>
  );
}

type Imported = { readonly kind: "ok"; readonly names: number } | { readonly kind: "error"; readonly key: SecretsKey; readonly code: string; readonly reason: string | null } | { readonly kind: "unreadable" };

function ImportCard({ runtime, onRestored }: { readonly runtime: AppRuntime; readonly onRestored: () => void }) {
  const t = useCatalog(SECRETS_MESSAGES);
  const { locale } = useLocale();
  const picker = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<{ readonly name: string; readonly text: string } | null>(null);
  const [passphrase, setPassphrase] = useState("");
  const [working, setWorking] = useState(false);
  const [outcome, setOutcome] = useState<Imported | null>(null);

  async function pick(chosen: File | undefined): Promise<void> {
    setOutcome(null);
    setFile(null);
    if (chosen === undefined) return;
    try {
      setFile({ name: chosen.name, text: await readFileText(chosen) });
    } catch {
      setOutcome({ kind: "unreadable" });
    }
  }

  async function restore(): Promise<void> {
    if (file === null) return;
    setWorking(true);
    try {
      const result = await importSecrets(runtime.data.ctx, file.text, passphrase);
      if (result.ok) {
        setOutcome({ kind: "ok", names: result.value.length });
        setFile(null);
        onRestored();
      } else {
        setOutcome({ kind: "error", key: importErrorKey(result.error), code: result.error.code, reason: "reason" in result.error ? result.error.reason : null });
      }
    } finally {
      setPassphrase("");
      setWorking(false);
    }
  }

  return (
    <Card>
      <form
        className={page["stack"]}
        onSubmit={(event) => {
          event.preventDefault();
          void restore();
        }}
      >
        <h2 className={page["heading"]}>{t("secrets.importTitle")}</h2>
        <p className={page["lead"]}>{t("secrets.importLead")}</p>
        <input ref={picker} hidden type="file" accept="application/json,.json" aria-label={t("secrets.choose")} onChange={(event) => void pick(event.target.files?.[0])} />
        <ActionBar
          primary={
            <Button type="button" variant={file === null ? "filled" : "tonal"} onClick={() => picker.current?.click()}>
              {t("secrets.choose")}
            </Button>
          }
        />
        {file !== null && (
          <>
            <Facts items={[{ label: t("secrets.chosen"), value: file.name }]} />
            <Field label={t("secrets.importPassphrase")} type="password" autoComplete="current-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
            <ActionBar
              primary={
                <Button type="submit" busy={working} disabled={passphrase.length === 0}>
                  {working ? t("secrets.importBusy") : t("secrets.importAction")}
                </Button>
              }
            />
          </>
        )}
        {outcome?.kind === "ok" && (
          <p className={page["lead"]} role="status">
            {t("secrets.imported")} {numberFormat(locale).format(outcome.names)}. {t("secrets.importedHint")}
          </p>
        )}
        {outcome?.kind === "unreadable" && <ErrorState title={t("secrets.readFailed")} />}
        {outcome?.kind === "error" && (
          <ErrorState title={t(outcome.key)}>
            <Disclosure title={t("secrets.details")}>
              <Facts items={[{ label: t("secrets.detailCode"), value: outcome.code }, ...(outcome.reason === null ? [] : [{ label: t("secrets.detailReason"), value: outcome.reason }])]} />
            </Disclosure>
          </ErrorState>
        )}
      </form>
    </Card>
  );
}
