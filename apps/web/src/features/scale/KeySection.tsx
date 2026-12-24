import { ActionBar, Button, Callout, ConfirmAction, Disclosure, Facts, Field, Section, Snackbar } from "@sinew/ui";
import { useState } from "react";
import { useCatalog } from "../../i18n/catalog";
import { cleanBindKey, cleanMac, deleteScaleSecrets, formatMac, saveScaleSecrets, type ScaleSecrets, type SecretsPort } from "./credentials";
import { SCALE_MESSAGES } from "./messages";
import styles from "./Scale.module.css";

/** Enter, see (hidden) and delete the bind key. The typed text lives only in this component's state until it is saved on the device. */
export function KeySection({ store, secrets, reload }: { readonly store: SecretsPort; readonly secrets: ScaleSecrets; readonly reload: () => Promise<void> }) {
  const t = useCatalog(SCALE_MESSAGES);
  const saved = secrets.key !== null;
  const [replacing, setReplacing] = useState(false);
  const [key, setKey] = useState("");
  const [mac, setMac] = useState("");
  const [problems, setProblems] = useState<{ readonly key?: string; readonly mac?: string }>({});
  const [notice, setNotice] = useState<"saved" | "deleted" | "failed" | null>(null);

  async function save(): Promise<void> {
    const cleanKey = cleanBindKey(key);
    const cleanedMac = cleanMac(mac);
    if (cleanKey === null || cleanedMac === null) {
      setProblems({ ...(cleanKey === null ? { key: t("scale.key.invalid") } : {}), ...(cleanedMac === null ? { mac: t("scale.key.invalidMac") } : {}) });
      return;
    }
    try {
      await saveScaleSecrets(store, { key: cleanKey, mac: cleanedMac });
    } catch {
      setNotice("failed");
      return;
    }
    setProblems({});
    setKey("");
    setMac("");
    setReplacing(false);
    setNotice("saved");
    await reload();
  }

  async function remove(): Promise<void> {
    try {
      await deleteScaleSecrets(store);
    } catch {
      setNotice("failed");
      return;
    }
    setNotice("deleted");
    await reload();
  }

  const showForm = !saved || replacing;
  const body = (
    <div className={styles["stack"]}>
      {saved && (
        <Facts
          items={[
            { label: t("scale.key.current"), value: t("scale.key.currentValue") },
            { label: t("scale.key.macCurrent"), value: secrets.mac === null ? t("scale.key.macNone") : formatMac(secrets.mac) },
          ]}
        />
      )}
      {showForm && (
        <form
          className={styles["form"]}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <Field
            label={t("scale.key.field")}
            hint={t("scale.key.fieldHint")}
            type="password"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={key}
            onChange={(event) => setKey(event.target.value)}
            {...(problems.key === undefined ? {} : { error: problems.key })}
          />
          <Field
            label={t("scale.key.mac")}
            hint={t("scale.key.macHint")}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            value={mac}
            onChange={(event) => setMac(event.target.value)}
            {...(problems.mac === undefined ? {} : { error: problems.mac })}
          />
          <ActionBar
            primary={
              <Button type="submit">{t("scale.key.save")}</Button>
            }
            {...(replacing
              ? {
                  tertiary: (
                    <Button variant="text" onClick={() => setReplacing(false)}>
                      {t("scale.key.cancel")}
                    </Button>
                  ),
                }
              : {})}
          />
        </form>
      )}
      {saved && !replacing && (
        <ActionBar
          secondary={
            <Button variant="tonal" onClick={() => setReplacing(true)}>
              {t("scale.key.replace")}
            </Button>
          }
          destructive={<ConfirmAction label={t("scale.key.delete")} prompt={t("scale.key.deletePrompt")} confirmLabel={t("scale.key.deleteConfirm")} cancelLabel={t("scale.key.cancel")} onConfirm={() => void remove()} />}
        />
      )}
      <Disclosure flush title={t("scale.where.title")}>
        <div className={styles["stack"]}>
          <p className={styles["lead"]}>{t("scale.where.body")}</p>
          <ol className={styles["list"]}>
            <li>{t("scale.where.step1")}</li>
            <li>{t("scale.where.step2")}</li>
            <li>{t("scale.where.step3")}</li>
            <li>{t("scale.where.step4")}</li>
          </ol>
          <Callout title={t("scale.where.warnTitle")}>
            <ul className={styles["list"]}>
              <li>{t("scale.where.warn1")}</li>
              <li>{t("scale.where.warn2")}</li>
              <li>{t("scale.where.warn3")}</li>
            </ul>
          </Callout>
        </div>
      </Disclosure>
    </div>
  );
  const toast = notice !== null && <Snackbar error={notice === "failed"}>{notice === "saved" ? t("scale.key.saved") : notice === "deleted" ? t("scale.key.deleted") : t("scale.key.failed")}</Snackbar>;
  // Once the key is saved the section has nothing to ask: it folds to one line and opens only to replace or delete the key.
  return saved ? (
    <>
      <Disclosure title={t("scale.key.title")} meta={t("scale.key.foldedMeta")}>
        <p className={styles["lead"]}>{t("scale.key.lead")}</p>
        {body}
      </Disclosure>
      {toast}
    </>
  ) : (
    <Section title={t("scale.key.title")} description={t("scale.key.lead")}>
      {body}
      {toast}
    </Section>
  );
}
