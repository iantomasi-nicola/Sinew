import type { StockMovement } from "@sinew/domain";
import { Button, buttonClassName, Card, Disclosure, ErrorState, Facts, List, ListItem, Metric, PageHeader, Skeleton, Snackbar, Split } from "@sinew/ui";
import { useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { undoMovement, type EntryMode } from "./actions";
import { EntrySheet } from "./EntrySheet";
import { fill, useFormat, type Format } from "./format";
import { DEFAULT_DAYS, endsOn, type FoodState, type Kitchen } from "./kitchen";
import { PANTRY_MESSAGES } from "./messages";
import styles from "./Pantry.module.css";
import { Problems } from "./Problems";
import { useKitchen } from "./useKitchen";

/** `/pantry/:foodId` — one food: how much is at home, a way to correct it, and every movement with its undo. */
export function PantryFood() {
  const { foodId } = useParams();
  return <WithRuntime>{(runtime) => <FoodScreen runtime={runtime} foodId={foodId ?? ""} />}</WithRuntime>;
}

const MODES: readonly EntryMode[] = ["count", "bought", "waste", "used"];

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
  if (state.status === "failed") return <ErrorState retry title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  const { kitchen, data } = state;
  const found = kitchen.states.find((s) => s.food.id === foodId);
  if (found === undefined) {
    return <PageHeader back={<BackLink to="/pantry">{t("pantry.back")}</BackLink>} title={t("pantry.notFound")} subtitle={t("pantry.notFoundBody")} />;
  }
  return <FoodDetail runtime={runtime} kitchen={kitchen} movements={data.movements} state={found} format={format} />;
}

function FoodDetail({ runtime, kitchen, movements, state, format }: { readonly runtime: AppRuntime; readonly kitchen: Kitchen; readonly movements: readonly StockMovement[]; readonly state: FoodState; readonly format: Format }) {
  const t = useCatalog(PANTRY_MESSAGES);
  const { food } = state;
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [message, setMessage] = useState<{ readonly kind: "status" | "error"; readonly text: string } | null>(null);
  const history = historyOf(movements, food.id);
  const byId = new Map(movements.map((m) => [m.id, m]));
  const ctx = runtime.data.ctx;
  const sheet = MODES.find((m) => m === params.get("sheet"));

  const undo = async (target: StockMovement): Promise<void> => {
    const done = await undoMovement(ctx, movements, target, kitchen.today);
    setMessage(done.ok ? { kind: "status", text: t("history.undoDone") } : { kind: "error", text: fill(t("history.undoFailed"), { reason: done.error }) });
  };

  const describeMovement = (m: StockMovement): string => {
    if (m.kind !== "reversal") return `${format.kind(m.kind)} ${format.quantity(m.quantity)}`;
    const target = byId.get(m.reverses);
    return `${format.kind("reversal")}: ${fill(t("history.reverses"), { day: target === undefined ? "?" : format.day(target.day) })}`;
  };

  const facts = [
    ...(state.reserved !== null && state.reserved.amount > 0 ? [{ label: t("pantry.reserved"), value: state.reserved.amount >= state.available.amount && state.available.amount > 0 ? t("pantry.reservedAll") : format.quantity(state.reserved) }] : []),
    ...(endsOn(state) !== null ? [{ label: t("pantry.endsLabel"), value: format.day(endsOn(state) ?? "") }] : []),
    ...(state.toBuy !== null && state.toBuy.amount > 0 ? [{ label: t("pantry.toBuy"), value: format.quantity(state.toBuy) }] : []),
    ...(state.unaccounted.amount > 0 ? [{ label: t("pantry.unaccounted"), value: <span className={styles["warn"]}>{format.quantity(state.unaccounted)}</span> }] : []),
  ];

  return (
    <>
      <PageHeader back={<BackLink to="/pantry">{t("pantry.back")}</BackLink>} title={food.name} {...(food.brand === null ? {} : { subtitle: food.brand })} />
      <Split
        asideStart
        aside={
          <>
            <Card>
              <Metric size="display" label={t("pantry.stock")} value={format.quantity(state.available)} />
              {facts.length > 0 && <Facts items={facts} />}
              {state.unaccounted.amount > 0 && <p className={styles["note"]}>{t("pantry.unaccountedHint")}</p>}
              {state.reserved !== null && state.reserved.amount === 0 && state.toBuy !== null && state.toBuy.amount === 0 && (
                <p className={styles["note"]}>{fill(t("pantry.noPlan"), { days: String(DEFAULT_DAYS) })}</p>
              )}
            </Card>
            <Card>
              <h2 className={styles["eyebrow"]}>{t("entry.title")}</h2>
              <div className={styles["actions"]}>
                {MODES.map((m) => (
                  <Link key={m} className={buttonClassName("tonal")} to={`?sheet=${m}`}>
                    {t(`entry.${m}`)}
                  </Link>
                ))}
              </div>
            </Card>
          </>
        }
      >
        <Disclosure title={fill(t("history.title"), { count: String(history.length) })}>
          {history.length === 0 ? (
            <p className={styles["note"]}>{t("history.empty")}</p>
          ) : (
            <List>
              {history.map(({ movement, undoneBy }) => (
                <ListItem
                  key={movement.id}
                  muted={undoneBy !== null}
                  title={describeMovement(movement)}
                  description={`${format.day(movement.day)}${undoneBy !== null ? ` · ${t("history.undone")}` : ""}`}
                  {...(movement.kind !== "reversal" && undoneBy === null
                    ? {
                        action: (
                          <Button variant="text" aria-label={fill(t("history.undoLabel"), { what: `${describeMovement(movement)} ${format.day(movement.day)}` })} onClick={() => void undo(movement)}>
                            {t("history.undo")}
                          </Button>
                        ),
                      }
                    : {})}
                />
              ))}
            </List>
          )}
        </Disclosure>
        <Problems problems={kitchen.problems} foods={kitchen.foods} />
      </Split>
      {sheet !== undefined && <EntrySheet ctx={ctx} food={food} state={state} mode={sheet} today={kitchen.today} onClose={() => void navigate(`/pantry/${food.id}`)} onSaved={(text) => setMessage({ kind: "status", text })} />}
      {message !== null && <Snackbar {...(message.kind === "error" ? { error: true } : {})}>{message.text}</Snackbar>}
    </>
  );
}
