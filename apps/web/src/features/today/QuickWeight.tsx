import { putRecord, removeRecord, weighInToData } from "@sinew/data";
import { createWeighIn, type IsoDate } from "@sinew/domain";
import { Button, Field, Snackbar } from "@sinew/ui";
import { useState } from "react";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { WEIGHT_MAX_KG, WEIGHT_MIN_KG } from "../checkin/form";
import { fill, parseDecimal } from "../checkin/format";
import { CHECKIN_MESSAGES } from "../checkin/messages";
import { WEIGH_INS } from "../checkin/records";
import { CHECKIN_SKIPS, readSkips, skipToData } from "../checkin/skips";
import { QUICK_MESSAGES } from "./quick-messages";
import styles from "./Today.module.css";

interface Saved {
  readonly id: string;
  /** The «I record nothing today» this weight took back, so that Undo can put it there again. */
  readonly skip: string | null;
}

/**
 * The weight of the morning, typed where it is asked for: one field and «Salva», on Today. It writes the same record as the Check-in with
 * the same limits, and nothing is filled in for the person (the latest weight is on the line above: repeated in the field it could be
 * saved by mistake as today's). Everything else of the day (fat, note, sleep) stays in the Check-in. It is a chunk of its own.
 */
export function QuickWeight({ runtime, today, open, onSave }: { readonly runtime: AppRuntime; readonly today: IsoDate; readonly open: boolean; readonly onSave: () => void }) {
  const t = useCatalog(CHECKIN_MESSAGES);
  const q = useCatalog(QUICK_MESSAGES);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<"saved" | "undone" | "failed" | null>(null);
  const [saved, setSaved] = useState<Saved | null>(null);
  const ctx = runtime.data.ctx;

  const save = async (): Promise<void> => {
    if (busy) return;
    const weightKg = parseDecimal(text);
    const range = { min: WEIGHT_MIN_KG, max: WEIGHT_MAX_KG };
    if (weightKg === null) return setError(fill(t("checkin.errWeight"), range));
    if (weightKg < WEIGHT_MIN_KG || weightKg > WEIGHT_MAX_KG) return setError(fill(t("checkin.errWeightRange"), range));
    setBusy(true);
    // Said before writing: once the weight is there the field closes, and only the message and its «Annulla» stay.
    onSave();
    const id = ctx.newId();
    const made = createWeighIn({ id, day: today, weightKg, source: "manual" });
    const written = made.ok ? await putRecord(ctx, { collection: WEIGH_INS, id }, weighInToData(made.value)) : null;
    if (written === null || !written.ok) {
      setBusy(false);
      setNotice("failed");
      return;
    }
    // A day with something recorded is no longer a skipped day (the Check-in does the same).
    const skip = readSkips(await ctx.store.list(CHECKIN_SKIPS)).skips.get(today)?.id ?? null;
    if (skip !== null) await removeRecord(ctx, { collection: CHECKIN_SKIPS, id: skip });
    setBusy(false);
    setSaved({ id, skip });
    setText("");
    setNotice("saved");
  };

  const undo = async (last: Saved): Promise<void> => {
    const removed = await removeRecord(ctx, { collection: WEIGH_INS, id: last.id });
    if (removed.ok && last.skip !== null) await putRecord(ctx, { collection: CHECKIN_SKIPS, id: last.skip }, skipToData(today));
    setSaved(null);
    setNotice(removed.ok ? "undone" : "failed");
  };

  return (
    <>
      {open && (
        <form
          className={styles["quickField"]}
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <Field
            label={q("quick.weight")}
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setError(null);
            }}
            action={
              <Button type="submit" variant="tonal" busy={busy}>
                {t("checkin.save")}
              </Button>
            }
            {...(error === null ? {} : { error })}
          />
        </form>
      )}
      {notice !== null && (
        <Snackbar
          error={notice === "failed"}
          action={
            notice === "saved" && saved !== null ? (
              <Button variant="text" onClick={() => void undo(saved)}>
                {t("checkin.undo")}
              </Button>
            ) : undefined
          }
        >
          {t(`checkin.${notice}`)}
        </Snackbar>
      )}
    </>
  );
}
