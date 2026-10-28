import type { Quantity, StockMovement } from "@sinew/domain";
import { Button, Card, Chip, ErrorState, QuantityField, Skeleton } from "@sinew/ui";
import { useState } from "react";
import { Link, useParams } from "react-router";
import { Disclosure } from "../../components/Disclosure";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { movementForEntry, recordMovement, undoMovement, type EntryError, type EntryMode } from "./actions";
import { fill, useFormat, type Format } from "./format";
import { DEFAULT_DAYS, type FoodState, type Kitchen } from "./kitchen";
import { PANTRY_MESSAGES } from "./messages";
import styles from "./Pantry.module.css";
import { Problems } from "./Problems";
import { unitsFor } from "./units";
import { useKitchen } from "./useKitchen";

/** `/pantry/:foodId` — one food: how much is at home, a way to correct it, and every movement with its undo. */
export function PantryFood() {
  const { foodId } = useParams();
  return <WithRuntime>{(runtime) => <FoodScreen runtime={runtime} foodId={foodId ?? ""} />}</WithRuntime>;
}

const MODES: readonly EntryMode[] = ["count", "bought", "waste"];

interface History {
  readonly movement: StockMovement;
  readonly undoneBy: StockMovement | null;
}

function historyOf(movements: readonly StockMovement[], foodId: string): readonly History[] {
  const undoneBy = new Map<string, StockMovement>();
  for (const m of movements) if (m.kind === "reversal" && !undoneBy.has(m.reverses)) undoneBy.set(m.reverses, m);
  return movements
    .filter((m) => m.foodId === foodId)
    .map((movement) => ({ movement, undoneBy: undoneBy.get(movement.id) ?? null }))
    .sort((a, b) => (a.movement.day === b.movement.day ? (a.movement.id < b.movement.id ? 1 : -1) : a.movement.day < b.movement.day ? 1 : -1));
}

function FoodScreen({ runtime, foodId }: { readonly runtime: AppRuntime; readonly foodId: string }) {
  const t = useCatalog(PANTRY_MESSAGES);
  const format = useFormat();
  const state = useKitchen(runtime, DEFAULT_DAYS);

  if (state.status === "loading") return <Skeleton />;
  if (state.status === "failed") return <ErrorState title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  const { kitchen, data } = state;
  const found = kitchen.states.find((s) => s.food.id === foodId);
  if (found === undefined) {
    return (
      <>
        <Link className={styles["back"]} to="/pantry">
          {t("pantry.back")}
        </Link>
        <h1 className={styles["title"]}>{t("pantry.notFound")}</h1>
        <p className={styles["lead"]}>{t("pantry.notFoundBody")}</p>
      </>
    );
  }
  return <FoodDetail runtime={runtime} kitchen={kitchen} movements={data.movements} state={found} format={format} />;
}

function FoodDetail({ runtime, kitchen, movements, state, format }: { readonly runtime: AppRuntime; readonly kitchen: Kitchen; readonly movements: readonly StockMovement[]; readonly state: FoodState; readonly format: Format }) {
  const t = useCatalog(PANTRY_MESSAGES);
  const { locale } = useLocale();
  const { food } = state;
  const [mode, setMode] = useState<EntryMode>("count");
  const [typed, setTyped] = useState<Quantity | null>(null);
  const [fieldKey, setFieldKey] = useState(0);
  const [message, setMessage] = useState<{ readonly kind: "status" | "error"; readonly text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const history = historyOf(movements, food.id);
  const byId = new Map(movements.map((m) => [m.id, m]));
  const ctx = runtime.data.ctx;

  const save = async (): Promise<void> => {
    if (typed === null) {
      setMessage({ kind: "error", text: t("entry.needQuantity") });
      return;
    }
    const movement = movementForEntry(mode, food, state.available, typed, ctx.newId(), kitchen.today);
    if (!movement.ok) {
      const error: EntryError = movement.error;
      setMessage({ kind: "error", text: t(`entry.${error}`) });
      return;
    }
    if (movement.value === null) {
      setMessage({ kind: "status", text: t("entry.nochange") });
      return;
    }
    setSaving(true);
    const written = await recordMovement(ctx, movement.value);
    setSaving(false);
    if (!written.ok) {
      setMessage({ kind: "error", text: fill(t("entry.failed"), { reason: written.error }) });
      return;
    }
    setMessage({ kind: "status", text: t(`entry.saved.${mode}`) });
    setTyped(null);
    setFieldKey((k) => k + 1);
  };

  const undo = async (target: StockMovement): Promise<void> => {
    const done = await undoMovement(ctx, movements, target, kitchen.today);
    setMessage(done.ok ? { kind: "status", text: t("history.undoDone") } : { kind: "error", text: fill(t("history.undoFailed"), { reason: done.error }) });
  };

  const describeMovement = (m: StockMovement): string => {
    if (m.kind !== "reversal") return `${format.kind(m.kind)} ${format.quantity(m.quantity)}`;
    const target = byId.get(m.reverses);
    return `${format.kind("reversal")}: ${fill(t("history.reverses"), { day: target === undefined ? "?" : format.day(target.day) })}`;
  };

  return (
    <>
      <Link className={styles["back"]} to="/pantry">
        {t("pantry.back")}
      </Link>
      <div>
        <h1 className={styles["title"]}>{food.name}</h1>
        {food.brand !== null && <p className={styles["lead"]}>{food.brand}</p>}
      </div>
      <Card>
        <dl className={styles["figures"]}>
          <div className={styles["figure"]}>
            <dt>{t("pantry.stock")}</dt>
            <dd className={styles["big"]}>{format.quantity(state.available)}</dd>
          </div>
          {state.reserved !== null && state.reserved.amount > 0 && (
            <div className={styles["figure"]}>
              <dt>{t("pantry.reserved")}</dt>
              <dd>{format.quantity(state.reserved)}</dd>
            </div>
          )}
          {state.toBuy !== null && state.toBuy.amount > 0 && (
            <div className={styles["figure"]}>
              <dt>{t("pantry.toBuy")}</dt>
              <dd>{format.quantity(state.toBuy)}</dd>
            </div>
          )}
          {state.unaccounted.amount > 0 && (
            <div className={styles["figure"]}>
              <dt className={styles["warn"]}>{t("pantry.unaccounted")}</dt>
              <dd>{format.quantity(state.unaccounted)}</dd>
            </div>
          )}
        </dl>
        {state.unaccounted.amount > 0 && <p className={styles["note"]}>{t("pantry.unaccountedHint")}</p>}
        {state.reserved !== null && state.reserved.amount === 0 && state.toBuy !== null && state.toBuy.amount === 0 && (
          <p className={styles["note"]}>{fill(t("pantry.noPlan"), { days: String(DEFAULT_DAYS) })}</p>
        )}
      </Card>
      <Card>
        <div className={styles["stack"]}>
          <h2 className={styles["lead"]}>{t("entry.title")}</h2>
          <div className={styles["choices"]} role="group" aria-label={t("entry.mode")}>
            {MODES.map((m) => (
              <Chip key={m} selected={mode === m} onToggle={() => setMode(m)}>
                {t(`entry.${m}`)}
              </Chip>
            ))}
          </div>
          <QuantityField
            key={fieldKey}
            label={t("entry.amount")}
            unitLabel={t("entry.unit")}
            units={unitsFor(food)}
            unitName={(u) => format.unit(u)}
            messages={{ negative: t("entry.negative"), notANumber: t("entry.notANumber"), incompatible: t("entry.incompatible") }}
            decimalSeparator={locale === "it" ? "," : "."}
            hint={t(`entry.${mode}Hint`)}
            onChange={(value) => setTyped(value)}
          />
          <div>
            <Button busy={saving} onClick={() => void save()}>
              {t("entry.save")}
            </Button>
          </div>
          {message !== null && (
            <p className={styles[message.kind]} role={message.kind === "error" ? "alert" : "status"}>
              {message.text}
            </p>
          )}
        </div>
      </Card>
      <Disclosure title={fill(t("history.title"), { count: String(history.length) })}>
        {history.length === 0 ? (
          <p className={styles["lead"]}>{t("history.empty")}</p>
        ) : (
          <ul className={styles["movements"]}>
            {history.map(({ movement, undoneBy }) => (
              <li key={movement.id} className={styles["movement"]}>
                <span className={styles["movementText"]}>
                  <span className={undoneBy === null ? undefined : styles["undone"]}>{describeMovement(movement)}</span>
                  <span className={styles["note"]}>
                    {format.day(movement.day)}
                    {undoneBy !== null && ` · ${t("history.undone")}`}
                  </span>
                </span>
                {movement.kind !== "reversal" && undoneBy === null && (
                  <Button variant="text" aria-label={fill(t("history.undoLabel"), { what: `${describeMovement(movement)} ${format.day(movement.day)}` })} onClick={() => void undo(movement)}>
                    {t("history.undo")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </Disclosure>
      <Problems problems={kitchen.problems} foods={kitchen.foods} />
    </>
  );
}
