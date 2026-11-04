import { type AiAnswerError, type AiFailure } from "@sinew/data";
import { foodAiContext, ok, type KnownFoodField, type Result } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Card, EmptyState, ErrorState, Facts, PageHeader, Snackbar, Switch } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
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
import { readEntry, type CaptureEntry } from "../capture/nav";
import { localIsoDate } from "../lib/numbers";
import { FOODS_MESSAGES } from "../messages";
import { fieldName, valueText, type Words } from "./format";
import { FILL_MESSAGES } from "./messages";
import { AI_FILL_REVIEW_PATH, type Asked } from "./nav";
import { fillRequest } from "./prompt";
import { readFillAnswer } from "./review";

/**
 * `/foods/ai-fill`: asks the AI to complete the food of the editor. It first says what goes out (name, description, the
 * values already there) and what to ask (the empty fields, a check of the values, the price); the answer always opens the
 * review. It is an action of the moment: offline it says so and queues nothing.
 */
export function FillPage() {
  const t = useCatalog(FILL_MESSAGES);
  const state = useLocation().state as unknown;
  const entry = useMemo(() => readEntry(state), [state]);
  return (
    <>
      <PageHeader back={<BackLink to={entry.from}>{t("ask.back")}</BackLink>} title={t("ask.title")} subtitle={t("ask.lead")} />
      <WithRuntime>{(runtime) => <FillFlow runtime={runtime} entry={entry} />}</WithRuntime>
    </>
  );
}

type Phase = { readonly kind: "setup" } | { readonly kind: "sending" } | { readonly kind: "failed"; readonly text: string };
type Key = "checking" | "yes" | "no";

/** The fields a person sees as «values» (brand and barcode go out as context but are not checked). */
const isValue = (known: KnownFoodField): boolean => known.field !== "brand" && known.field !== "barcode";

function FillFlow({ runtime, entry }: { readonly runtime: AppRuntime; readonly entry: CaptureEntry }) {
  const t = useCatalog(FILL_MESSAGES);
  const ta = useCatalog(AI_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const { locale } = useLocale();
  const env = useCaptureEnv();
  const client = useAiClient(runtime);
  const navigate = useNavigate();
  const context = useMemo(() => foodAiContext(draftFromForm(entry.form, entry.id)), [entry]);
  const available = useMemo(() => ({ fill: context.missing.length > 0, correct: context.known.some(isValue) }), [context]);
  const [asked, setAsked] = useState<Asked>({ fill: available.fill, correct: available.correct, price: entry.form.priceAmount.trim() === "" });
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

  // Nothing goes on after the person leaves.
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
    void navigate(AI_FILL_REVIEW_PATH, {
      replace: true,
      state: { entry, asked, answer: { text: asking.value.value.text, model: asking.value.model.slice(0, 80) }, at: localIsoDate(runtime.data.ctx.now()) },
    });
  }, [env, client, context, asked, locale, entry, navigate, runtime, failWith]);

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
          sticky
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
      {problem !== null && (
        <Card level="container" role="status">
          <p className={capture["note"]}>{problem}</p>
        </Card>
      )}
      <Card aria-labelledby="fill-sent">
        <h2 id="fill-sent" className={capture["cardTitle"]}>
          {t("ask.sendTitle")}
        </h2>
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
        <h2 id="fill-tasks" className={capture["cardTitle"]}>
          {t("ask.tasksTitle")}
        </h2>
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
        {entry.form.priceAmount.trim() !== "" && <p className={capture["note"]}>{t("ask.task.priceHave")}</p>}
      </Card>
      <ActionBar
        sticky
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
