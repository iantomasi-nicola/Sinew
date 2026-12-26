import type { DataContext } from "@sinew/data";
import { createExtraItem, type ExtraItem } from "@sinew/domain";
import { ActionBar, Button, Field, Sheet } from "@sinew/ui";
import { useState } from "react";
import { useCatalog } from "../../i18n/catalog";
import { fill } from "../pantry/format";
import { saveExtra } from "./actions";
import { SHOPPING_MESSAGES } from "./messages";
import { parseEuro } from "./money-input";
import styles from "./Shopping.module.css";

interface Props {
  readonly ctx: DataContext;
  readonly extra: ExtraItem;
  readonly onDone: (text: string) => void;
  readonly onClose: () => void;
}

/** «Edit product»: name, expected price and repeat of an extra that already exists (the same fields as when it was added). */
export function ExtraSheet({ ctx, extra, onDone, onClose }: Props) {
  const t = useCatalog(SHOPPING_MESSAGES);
  const [name, setName] = useState(extra.name);
  const [price, setPrice] = useState(extra.expectedPrice === undefined ? "" : `${String(Math.trunc(extra.expectedPrice.minor / 100))},${String(extra.expectedPrice.minor % 100).padStart(2, "0")}`);
  const [repeat, setRepeat] = useState(extra.repeatEveryDays === undefined ? "" : String(extra.repeatEveryDays));
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const save = async (): Promise<void> => {
    const money = parseEuro(price);
    if (money === "invalid") return setError(t("shop.addExtraInvalidPrice"));
    const every = repeat.trim() === "" ? null : Number(repeat.trim());
    if (every !== null && (!Number.isSafeInteger(every) || every < 1)) return setError(t("shop.addExtraInvalidRepeat"));
    const made = createExtraItem({ id: extra.id, name, ...(money === null ? {} : { expectedPrice: money }), ...(every === null ? {} : { repeatEveryDays: every }) });
    if (!made.ok) return setError(made.error === "invalid-name" ? t("shop.addExtraInvalidName") : fill(t("shop.failed"), { reason: made.error }));
    setSaving(true);
    const saved = await saveExtra(ctx, made.value);
    setSaving(false);
    if (!saved.ok) return setError(fill(t("shop.failed"), { reason: saved.error }));
    onDone(fill(t("shop.extraSaved"), { name: made.value.name }));
    onClose();
  };

  return (
    <Sheet
      title={t("shop.extraEdit")}
      closeLabel={t("shop.close")}
      onClose={onClose}
      actions={
        <ActionBar
          label={t("shop.extraEdit")}
          primary={
            <Button busy={saving} disabled={name.trim() === ""} onClick={() => void save()}>
              {t("shop.extraSave")}
            </Button>
          }
        />
      }
    >
      <div className={styles["stack"]}>
        <Field label={t("shop.addExtraName")} value={name} onChange={(event) => setName(event.target.value)} autoComplete="off" />
        <Field label={t("shop.addExtraPrice")} hint={t("shop.addExtraPriceHint")} inputMode="decimal" autoComplete="off" value={price} onChange={(event) => setPrice(event.target.value)} />
        <Field label={t("shop.addExtraRepeat")} hint={t("shop.addExtraRepeatHint")} inputMode="numeric" autoComplete="off" value={repeat} onChange={(event) => setRepeat(event.target.value)} />
      </div>
      {error !== null && (
        <p className={styles["error"]} role="alert">
          {error}
        </p>
      )}
    </Sheet>
  );
}
