import { type AiAnswerError, type AiFailure } from "@sinew/data";
import { foodAiContext, ok, type KnownFoodField, type Result } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Card, EmptyState, ErrorState, Facts, List, ListItem, Section, Snackbar, Switch } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { Sheet } from "../../../components/Sheet";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { askAi } from "../../ai/ask";
import { useAiClient } from "../../ai/AiClientContext";
import { AI_KEYS_PATH } from "../../ai/AiKeys";
import { aiErrorKey, AI_MESSAGES } from "../../ai/messages";
import capture from "../capture/Capture.module.css";
import { draftFromForm } from "../capture/draft";
import { useCaptureEnv } from "../capture/env";
import type { Applied } from "../capture/nav";
import type { FoodForm } from "../lib/food-form";
import { localIsoDate } from "../lib/numbers";
import { FOODS_MESSAGES } from "../messages";
import { FillReview, type FillItem, type FillReviewLabels } from "./FillReview";
import { fieldName, valueText, type Words } from "./format";
import { FILL_MESSAGES } from "./messages";
import type { Asked, FillReviewState } from "./nav";
import { fillRequest } from "./prompt";
import { applyAccepted, buildFillReview, readFillAnswer, type FillReview as FillReviewModel, type FillRow } from "./review";

export interface FillSheetProps {
  readonly runtime: AppRuntime;
  /** The id of the food being edited, `null` for a new one. */
  readonly id: string | null;
  /** The form as it is now. The sheet is modal, so it cannot change while the sheet is open. */
  readonly form: FoodForm;
  /** The person kept some proposals: the editor writes them in its draft and closes the sheet. */
  readonly onApply: (applied: Applied) => void;
  readonly onClose: () => void;
}

/**
 * «Fill in with AI», a sheet over the editor of the food (the editor below stays as it is). It first says what goes out
 * (name, description, the values already there) and what to ask (the empty fields, a check of the values, the price);
 * then it waits (with the time that passed and a stop), then shows the proposals one by one to keep or drop. It is an
 * action of the moment: offline it says so and queues nothing. It writes nothing itself: Apply hands the editor the new form.
 */
export function FillSheet({ runtime, id, form, onApply, onClose }: FillSheetProps) {
  const t = useCatalog(FILL_MESSAGES);
  return (
    <Sheet title={t("ask.title")} closeLabel={t("ask.dismiss")} onClose={onClose}>
      <Flow runtime={runtime} id={id} form={form} onApply={onApply} onClose={onClose} />
    </Sheet>
  );
}

interface Answered {
  readonly state: FillReviewState;
  /** How long the call took, in milliseconds, as the person lived it (all the models that were tried). */
  readonly ms: number;
}

type Phase = { readonly kind: "setup" } | { readonly kind: "sending" } | { readonly kind: "failed"; readonly text: string } | { readonly kind: "review"; readonly answered: Answered };
type Key = "checking" | "yes" | "no";

/** The fields a person sees as «values» (brand and barcode go out as context but are not checked). */
const isValue = (known: KnownFoodField): boolean => known.field !== "brand" && known.field !== "barcode";

function Flow({ runtime, id, form, onApply, onClose }: FillSheetProps) {
  const t = useCatalog(FILL_MESSAGES);
  const ta = useCatalog(AI_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const { locale } = useLocale();
  const env = useCaptureEnv();
  const client = useAiClient(runtime);
  const context = useMemo(() => foodAiContext(draftFromForm(form, id)), [form, id]);
  const available = useMemo(() => ({ fill: context.missing.length > 0, correct: context.known.some(isValue) }), [context]);
  const [asked, setAsked] = useState<Asked>({ fill: available.fill, correct: available.correct, price: form.priceAmount.trim() === "" });
  const [phase, setPhase] = useState<Phase>({ kind: "setup" });
  const [key, setKey] = useState<Key>("checking");
  const [online, setOnline] = useState(() => env.isOnline());
  const [seconds, setSeconds] = useState(0);
  const [cancelled, setCancelled] = useState(false);
  const stopper = useRef<AbortController | null>(null);
  const words: Words = useMemo(() => ({ food: tf, fill: t }), [tf, t]);

  useEffect(() => {
    let alive = true;
    void client.services().then((services) => {
      if (alive) setKey(services.length > 0 ? "yes" : "no");
    });
    return () => {
      alive = false;
    };
  }, [client]);

  // Nothing goes on after the sheet is closed.
  useEffect(() => () => stopper.current?.abort(), []);

  useEffect(() => env.onOnline(() => setOnline(true)), [env]);

  useEffect(() => {
    if (phase.kind !== "sending") return;
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [phase.kind]);

  const failWith = useCallback(
    (failure: AiFailure): void => {
      if (failure.error.kind === "aborted") {
        setCancelled(true);
        setPhase({ kind: "setup" });
        return;
      }
      if (failure.error.kind === "network" && !env.isOnline()) {
        setOnline(false);
        setPhase({ kind: "setup" });
        return;
      }
      setPhase({ kind: "failed", text: ta(aiErrorKey(failure.error)) });
    },
    [env, ta],
  );

  const send = useCallback(async (): Promise<void> => {
    setCancelled(false);
    if (!env.isOnline()) {
      setOnline(false);
      return;
    }
    const controller = new AbortController();
    stopper.current = controller;
    setSeconds(0);
    setPhase({ kind: "sending" });
    const started = performance.now();
    const asking = await askAi(client, fillRequest(context, asked, locale, controller.signal), (text): Result<{ readonly text: string }, AiAnswerError> => {
      const read = readFillAnswer(text, asked);
      return read.ok ? ok({ text }) : read;
    });
    if (stopper.current !== controller) return;
    stopper.current = null;
    if (!asking.ok) {
      failWith(asking.error);
      return;
    }
    const state: FillReviewState = { id, form, asked, answer: { text: asking.value.value.text, model: asking.value.model.slice(0, 80) }, at: localIsoDate(runtime.data.ctx.now()) };
    setPhase({ kind: "review", answered: { state, ms: Math.round(performance.now() - started) } });
  }, [env, client, context, asked, locale, id, form, runtime, failWith]);

  if (phase.kind === "review") return <Loaded answered={phase.answered} onApply={onApply} onClose={onClose} />;

  if (key === "no") {
    return (
      <EmptyState
        title={t("ask.noKeyTitle")}
        action={
          <Link to={AI_KEYS_PATH} className={buttonClassName("filled")}>
            {t("ask.noKeyLink")}
          </Link>
        }
      >
        {t("ask.noKeyBody")}
      </EmptyState>
    );
  }

  if (phase.kind === "sending") {
    return (
      <Card>
        <div className={capture["progress"]} aria-hidden="true" />
        <p className={capture["note"]} role="status">
          {t("ask.sending").replace("{n}", String(seconds))}
        </p>
        <ActionBar
          secondary={
            <Button variant="tonal" onClick={() => stopper.current?.abort()}>
              {t("ask.cancel")}
            </Button>
          }
        />
      </Card>
    );
  }

  if (phase.kind === "failed") {
    return (
      <>
        <ErrorState title={t("ask.failedTitle")}>{phase.text}</ErrorState>
        <ActionBar
          primary={<Button onClick={() => void send()}>{t("ask.retry")}</Button>}
          tertiary={
            <Button variant="text" onClick={() => setPhase({ kind: "setup" })}>
              {t("ask.change")}
            </Button>
          }
        />
      </>
    );
  }

  const named = context.userText.name !== null;
  const anything = asked.fill || asked.correct || asked.price;
  const knownText = context.known.map((k) => `${fieldName(k.field, words)} ${valueText(k.field, k.value, locale, words)}`);
  const problem = !named ? t("ask.needName") : !anything ? t("ask.noTask") : !online ? t("ask.offline") : null;

  return (
    <>
      <p className={capture["note"]}>{t("ask.lead")}</p>
      {problem !== null && (
        <Card level="container" role="status">
          <p className={capture["note"]}>{problem}</p>
        </Card>
      )}
      <Card aria-labelledby="fill-sent">
        <h3 id="fill-sent" className={capture["cardTitle"]}>
          {t("ask.sendTitle")}
        </h3>
        <p className={capture["note"]}>{t("ask.sendBody")}</p>
        <Facts
          items={[
            { label: t("ask.sent.name"), value: context.userText.name ?? t("ask.sent.none") },
            { label: t("ask.sent.description"), value: context.userText.description ?? t("ask.sent.noDescription") },
            { label: t("ask.sent.known"), value: knownText.length === 0 ? t("ask.sent.none") : knownText.join(" · ") },
          ]}
        />
      </Card>
      <Card aria-labelledby="fill-tasks">
        <h3 id="fill-tasks" className={capture["cardTitle"]}>
          {t("ask.tasksTitle")}
        </h3>
        <Switch checked={asked.fill} disabled={!available.fill} onChange={(fill) => setAsked({ ...asked, fill })}>
          {t("ask.task.fill")}
        </Switch>
        {!available.fill && <p className={capture["note"]}>{t("ask.task.fillNone")}</p>}
        <Switch checked={asked.correct} disabled={!available.correct} onChange={(correct) => setAsked({ ...asked, correct })}>
          {t("ask.task.correct")}
        </Switch>
        {!available.correct && <p className={capture["note"]}>{t("ask.task.correctNone")}</p>}
        <Switch checked={asked.price} onChange={(price) => setAsked({ ...asked, price })}>
          {t("ask.task.price")}
        </Switch>
        {form.priceAmount.trim() !== "" && <p className={capture["note"]}>{t("ask.task.priceHave")}</p>}
      </Card>
      <ActionBar
        primary={
          <Button disabled={problem !== null || key === "checking"} onClick={() => void send()}>
            {t("ask.go")}
          </Button>
        }
      />
      {cancelled && (
        <Snackbar
          action={
            <Button variant="text" onClick={() => setCancelled(false)}>
              {t("ask.dismiss")}
            </Button>
          }
        >
          {t("ask.cancelled")}
        </Snackbar>
      )}
    </>
  );
}

function Loaded({ answered, onApply, onClose }: { readonly answered: Answered; readonly onApply: (applied: Applied) => void; readonly onClose: () => void }) {
  const t = useCatalog(FILL_MESSAGES);
  const built = useMemo(() => buildFillReview(answered.state), [answered]);
  if (!built.ok) return <ErrorState title={t("review.unreadableTitle")}>{t("review.unreadableBody")}</ErrorState>;
  return <Proposals answered={answered} review={built.value} onApply={onApply} onClose={onClose} />;
}

/**
 * What the AI proposed, one row each, every one selected. The person keeps the ones they want; Apply hands the editor
 * exactly those, written on the form as it is now (nothing is saved yet). What the person confirmed by hand is not offered,
 * only mentioned.
 */
function Proposals({ answered, review, onApply, onClose }: { readonly answered: Answered; readonly review: FillReviewModel; readonly onApply: (applied: Applied) => void; readonly onClose: () => void }) {
  const t = useCatalog(FILL_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const { locale } = useLocale();
  const [problem, setProblem] = useState<string | null>(null);
  const words: Words = { food: tf, fill: t };

  // What every food proposal has in common is said once; a row keeps its own confidence or reason only when it differs.
  // A correction always keeps its own reason: it is the point of the row.
  const fills = review.rows.filter((row) => row.field !== "price" && row.kind === "fill");
  const shared = <T,>(pick: (row: FillRow) => T | null): T | null => {
    const first = fills.length < 2 || fills[0] === undefined ? null : pick(fills[0]);
    return first !== null && fills.every((row) => pick(row) === first) ? first : null;
  };
  const sharedConfidence = shared((row) => row.confidence);
  const sharedReason = shared((row) => row.reason);
  const summary = [sharedConfidence === null ? null : t(`review.confidence.${sharedConfidence}`), sharedReason].filter((x) => x !== null).join(" · ");

  const show = (row: FillRow, value: unknown): string => valueText(row.field, value, locale, words);
  const item = (row: FillRow): FillItem => {
    const values = review.values.get(row.id);
    return {
      id: row.id,
      field: fieldName(row.field, words),
      kind: row.kind,
      kindLabel: t(`review.kind.${row.kind}`),
      current: values?.current == null ? null : show(row, values.current),
      proposed: show(row, values?.proposed),
      confidence: row.confidence === null || (row.kind === "fill" && row.confidence === sharedConfidence) ? null : t(`review.confidence.${row.confidence}`),
      reason: row.reason === null || (row.kind === "fill" && row.reason === sharedReason) ? null : row.reason,
    };
  };

  const labels: FillReviewLabels = {
    title: t("review.listTitle"),
    counter: (selected, total) => t("review.counter").replace("{n}", String(selected)).replace("{total}", String(total)),
    acceptAll: t("review.acceptAll"),
    rejectAll: t("review.rejectAll"),
    apply: t("review.apply"),
    discard: t("review.discard"),
    back: t("review.back"),
    empty: t("review.empty"),
    provenance: t("review.prov"),
    emptyTitle: t("review.emptyTitle"),
    emptyBody: t("review.emptyBody"),
  };

  function apply(selected: readonly string[]): void {
    const result = applyAccepted(review, selected, answered.state.form);
    if (!result.ok) {
      setProblem(t("review.impossible"));
      return;
    }
    onApply({ form: result.value.form, via: "ai", changed: result.value.changed, conflicts: result.value.conflicts });
  }

  const keptList = review.kept.map((field) => fieldName(field, words)).join(", ");
  const lines = [...(review.kept.length > 0 ? [t("review.kept").replace("{list}", keptList)] : []), ...review.notes.map((note) => t(`review.note.${note}`))];
  const seconds = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(answered.ms / 1000);

  return (
    <>
      <p className={capture["note"]}>{t("review.lead")}</p>
      <FillReview items={review.rows.map(item)} summary={summary === "" ? null : summary} labels={labels} onConfirm={apply} onCancel={onClose} />
      {lines.length > 0 && (
        <Card level="container">
          <ul className={capture["plainList"]}>
            {lines.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </Card>
      )}
      {review.doubts.length > 0 && (
        <Section title={t("review.doubtsTitle")} description={t("review.doubtsBody")}>
          <List label={t("review.doubtsTitle")}>
            {review.doubts.map((row) => {
              const values = review.values.get(row.id);
              return (
                <ListItem
                  key={row.id}
                  title={t("review.doubt")
                    .replace("{field}", fieldName(row.field, words))
                    .replace("{current}", values?.current == null ? t("review.empty") : show(row, values.current))
                    .replace("{proposed}", show(row, values?.proposed))}
                />
              );
            })}
          </List>
        </Section>
      )}
      <p className={capture["note"]}>{t("review.model").replace("{model}", review.model).replace("{s}", seconds)}</p>
      {problem !== null && <Snackbar error>{problem}</Snackbar>}
    </>
  );
}
