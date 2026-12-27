import { type AiFailure } from "@sinew/data";
import { foodAiContext, NUTRIENT_KEYS, type KnownFoodField } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Card, EmptyState, ErrorState, Facts, Field, List, ListItem, Section, Sheet, Snackbar, Switch } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { useAiClient } from "../../ai/AiClientContext";
import { AI_KEYS_PATH, USDA_KEY_PATH } from "../../ai/keys-paths";
import { KeyFixLink } from "../../ai/KeyFixLink";
import { aiErrorKey, AI_MESSAGES } from "../../ai/messages";
import capture from "../capture/Capture.module.css";
import { draftFromForm } from "../capture/draft";
import { useCaptureEnv } from "../capture/env";
import type { Applied } from "../capture/nav";
import type { FoodForm } from "../lib/food-form";
import { localIsoDate } from "../lib/numbers";
import { FOODS_MESSAGES } from "../messages";
import { groundFood } from "../reference/ground";
import { REFERENCE_MESSAGES } from "../reference/messages";
import { useReferenceClient } from "../reference/ReferenceClientContext";
import { ReferenceSource } from "../reference/ReferenceSource";
import { candidateInMl, referenceErrorKey, type ReferenceCandidate } from "../reference/usda";
import { runEstimate } from "./estimate";
import { dropAnswer, keepAnswer, keptAnswer } from "./kept";
import { ManualUsda } from "./ManualUsda";
import { OffCompare } from "./OffCompare";
import { FillReview, type FillItem, type FillReviewLabels } from "./FillReview";
import { fieldName, valueText, type Words } from "./format";
import { FILL_MESSAGES } from "./messages";
import type { Asked, FillReviewState } from "./nav";
import { applyAccepted, buildFillReview, type FillReview as FillReviewModel, type FillRow, type RowWarning } from "./review";
import { numberFormat } from "../../../i18n/intl";

export interface FillSheetProps {
  readonly runtime: AppRuntime;
  /** The id of the food being edited, `null` for a new one. */
  readonly id: string | null;
  /** The form as it is now. The sheet is modal, so it cannot change while the sheet is open. */
  readonly form: FoodForm;
  /** The person kept some proposals: the editor writes them in its draft and closes the sheet. */
  readonly onApply: (applied: Applied) => void;
  readonly onClose: () => void;
  /** Whether the price is asked and proposed (a new food of a recipe import has none to keep, so it is not). Default: yes. */
  readonly withPrice?: boolean;
}

/**
 * «Fill in with AI», a sheet over the editor of the food (the editor below stays as it is). It first says what goes out
 * (name, description, the values already there) and what to ask (the empty fields, a check of the values, the price);
 * then it waits (with the time that passed and a stop), then shows the proposals one by one to keep or drop. It is an
 * action of the moment: offline it says so and queues nothing. It writes nothing itself: Apply hands the editor the new form.
 */
export function FillSheet({ runtime, id, form, onApply, onClose, withPrice = true }: FillSheetProps) {
  const t = useCatalog(FILL_MESSAGES);
  return (
    <Sheet title={t("ask.title")} closeLabel={t("ask.dismiss")} onClose={onClose}>
      <Flow runtime={runtime} id={id} form={form} onApply={onApply} onClose={onClose} withPrice={withPrice} />
    </Sheet>
  );
}

interface Answered {
  readonly state: FillReviewState;
  /** How long the call took, in milliseconds, as the person lived it (all the models that were tried). */
  readonly ms: number;
  /** Whether the shared trial key of the reference database was used. */
  readonly demoKey: boolean;
}

type Via = "gemini" | "reference";
type Phase =
  | { readonly kind: "setup" }
  | { readonly kind: "sending"; readonly via: Via }
  | { readonly kind: "failed"; readonly text: string; readonly via: Via; readonly detail?: string; readonly fix?: string }
  | { readonly kind: "nomatch"; readonly why: "no-candidates" | "none-suitable"; readonly reason: string | null }
  | { readonly kind: "review"; readonly answered: Answered; readonly again?: boolean };
type Key = "checking" | "yes" | "no";

/** The fields a person sees as «values» (brand and barcode go out as context but are not checked). */
const isValue = (known: KnownFoodField): boolean => known.field !== "brand" && known.field !== "barcode";

/** The longest description the sheet takes (the notes of a food hold 500). */
export const DESCRIBE_MAX = 300;

const tidy = (text: string): string => text.trim().replace(/\s+/g, " ");

/** The description box starts as the name and the notes together, one line. */
export const describedOf = (form: FoodForm): string => [tidy(form.name), tidy(form.description)].filter((part) => part !== "").join(" — ").slice(0, DESCRIBE_MAX);

/**
 * The food as the sheet will send it. The description box starts as `describedOf(form)`; left as it was, the form is
 * untouched. Changed, it becomes the notes (the name part at its start is not repeated there), and the name too when there
 * is none yet.
 */
export function formWithDescription(form: FoodForm, text: string): FoodForm {
  const clean = tidy(text).slice(0, DESCRIBE_MAX);
  if (clean === describedOf(form)) return form;
  const name = tidy(form.name);
  if (name === "") return { ...form, name: clean, description: clean };
  const rest = clean.startsWith(name) ? clean.slice(name.length).replace(/^[\s—–:,-]+/, "") : clean;
  return { ...form, description: rest };
}

function Flow({ runtime, id, form: opened, onApply, onClose, withPrice = true }: FillSheetProps) {
  const t = useCatalog(FILL_MESSAGES);
  const ta = useCatalog(AI_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const { locale } = useLocale();
  const env = useCaptureEnv();
  const client = useAiClient(runtime);
  const reference = useReferenceClient(runtime);
  const tr = useCatalog(REFERENCE_MESSAGES);
  const [described, setDescribed] = useState(() => describedOf(opened));
  const form = useMemo(() => formWithDescription(opened, described), [opened, described]);
  const context = useMemo(() => foodAiContext(draftFromForm(form, id)), [form, id]);
  const available = useMemo(() => ({ fill: context.missing.length > 0, correct: context.known.some(isValue), reference: context.missing.some((field) => (NUTRIENT_KEYS as readonly string[]).includes(field)) }), [context]);
  const [asked, setAsked] = useState<Asked>({ fill: available.fill, correct: available.correct, price: withPrice && form.priceAmount.trim() === "" });
  // Closed with Discard a moment ago and nothing changed since: the same answer is shown again, without asking twice.
  const [phase, setPhase] = useState<Phase>(() => {
    const again = keptAnswer<Answered>(runtime, id, opened);
    return again === null ? { kind: "setup" } : { kind: "review", answered: again, again: true };
  });
  const [key, setKey] = useState<Key>("checking");
  const [online, setOnline] = useState(() => env.isOnline());
  const [seconds, setSeconds] = useState(0);
  const [cancelled, setCancelled] = useState(false);
  const [demo, setDemo] = useState(false);
  const stopper = useRef<AbortController | null>(null);
  const applied = useRef(false);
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

  useEffect(() => {
    let alive = true;
    void reference.usesDemoKey().then((value) => {
      if (alive) setDemo(value);
    });
    return () => {
      alive = false;
    };
  }, [reference]);

  // What came back is kept for a few minutes, in case the sheet is closed with Discard and opened again.
  useEffect(() => {
    if (phase.kind === "review" && !applied.current) keepAnswer(runtime, id, opened, phase.answered);
  }, [phase, runtime, id, opened]);

  // Nothing goes on after the sheet is closed.
  useEffect(() => () => stopper.current?.abort(), []);

  useEffect(() => env.onOnline(() => setOnline(true)), [env]);

  useEffect(() => {
    if (phase.kind !== "sending") return;
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [phase.kind]);

  const failWith = useCallback(
    (failure: AiFailure, via: Via): void => {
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
      setPhase({ kind: "failed", text: ta(aiErrorKey(failure.error)), via, ...(failure.error.kind === "auth" ? { fix: AI_KEYS_PATH } : {}) });
    },
    [env, ta],
  );

  /** Starts a request: the stop button, the clock and the offline check are the same for both ways. */
  const begin = useCallback(
    (via: Via): AbortController | null => {
      setCancelled(false);
      if (!env.isOnline()) {
        setOnline(false);
        return null;
      }
      const controller = new AbortController();
      stopper.current = controller;
      setSeconds(0);
      setPhase({ kind: "sending", via });
      return controller;
    },
    [env],
  );

  const today = (): string => localIsoDate(runtime.data.ctx.now());

  /** «Generate with Gemini AI»: two models estimate, the answers are compared in the review. */
  const sendGemini = useCallback(async (): Promise<void> => {
    const controller = begin("gemini");
    if (controller === null) return;
    const started = performance.now();
    const result = await runEstimate(client, context, asked, locale, controller.signal);
    if (stopper.current !== controller) return;
    stopper.current = null;
    if (!result.ok) {
      failWith(result.error, "gemini");
      return;
    }
    const state: FillReviewState = { via: "gemini", id, form, asked, at: today(), answers: result.value.map((a) => ({ text: a.text, model: a.model.slice(0, 80) })) };
    setPhase({ kind: "review", answered: { state, ms: Math.round(performance.now() - started), demoKey: false } });
  }, [begin, client, context, asked, locale, id, form, runtime, failWith]);

  /** A record chosen (by the AI or by the person) becomes the review: for a food in ml its values are per 100 g, so they are converted with the density the same record gives, or not at all. */
  const showRecord = useCallback(
    async (controller: AbortController, started: number, chosen: ReferenceCandidate, how: { readonly reason: string | null; readonly queries: readonly string[]; readonly model: string | null }): Promise<void> => {
      let candidate = chosen;
      let density: number | null = null;
      if (form.basis !== "ml") stopper.current = null;
      else {
        const measured = await reference.density(candidate.id, controller.signal);
        if (stopper.current !== controller) return;
        stopper.current = null;
        if (!measured.ok) {
          setPhase({ kind: "failed", text: tr(referenceErrorKey(measured.error)), via: "reference", ...(measured.error.kind === "auth" ? { fix: USDA_KEY_PATH } : {}), ...(measured.error.detail === undefined ? {} : { detail: measured.error.detail }) });
          return;
        }
        if (measured.value === null) {
          setPhase({ kind: "failed", text: t("review.noDensity"), via: "reference" });
          return;
        }
        density = measured.value;
        candidate = candidateInMl(candidate, density);
      }
      const state: FillReviewState = {
        via: "reference",
        id,
        form,
        asked: { fill: true, correct: false, price: false },
        at: today(),
        match: { candidate, reason: how.reason, queries: how.queries, model: how.model, ...(density === null ? {} : { density }) },
      };
      setPhase({ kind: "review", answered: { state, ms: Math.round(performance.now() - started), demoKey: await reference.usesDemoKey() } });
    },
    [reference, form, id, tr, t, today],
  );

  /** «Generate from USDA»: the AI finds the record, the numbers are the record's. */
  const sendReference = useCallback(async (): Promise<void> => {
    const controller = begin("reference");
    if (controller === null) return;
    const started = performance.now();
    const grounded = await groundFood({ ai: client, reference }, { name: context.userText.name ?? "", description: context.userText.description }, locale, controller.signal);
    if (stopper.current !== controller) return;
    // A food in ml still has the density to ask for: the stop button keeps working until then.
    if (!(grounded.kind === "matched" && form.basis === "ml")) stopper.current = null;
    if (grounded.kind === "failed" && grounded.step === "ai") {
      failWith(grounded.failure, "reference");
      return;
    }
    if (grounded.kind === "failed") {
      if (grounded.error.kind === "aborted") {
        setCancelled(true);
        setPhase({ kind: "setup" });
      } else if (grounded.error.kind === "network" && !env.isOnline()) {
        setOnline(false);
        setPhase({ kind: "setup" });
      } else setPhase({ kind: "failed", text: tr(referenceErrorKey(grounded.error)), via: "reference", ...(grounded.error.kind === "auth" ? { fix: USDA_KEY_PATH } : {}), ...(grounded.error.detail === undefined ? {} : { detail: grounded.error.detail }) });
      return;
    }
    if (grounded.kind === "none") {
      setPhase({ kind: "nomatch", why: grounded.why, reason: grounded.reason });
      return;
    }
    await showRecord(controller, started, grounded.candidate, { reason: grounded.reason, queries: grounded.queries, model: grounded.model.slice(0, 80) });
  }, [begin, client, reference, context, locale, id, form, runtime, failWith, env, tr, showRecord]);

  if (phase.kind === "review") {
    return (
      <Loaded
        answered={phase.answered}
        again={phase.again === true}
        onApply={(done) => {
          applied.current = true;
          dropAnswer(runtime, id);
          onApply(done);
        }}
        onClose={onClose}
      />
    );
  }

  if (key === "no") {
    return (
      <>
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
        <ManualUsda
          reference={reference}
          initial={context.userText.name ?? ""}
          online={online}
          onChoose={(candidate, query) => {
            const controller = begin("reference");
            if (controller !== null) void showRecord(controller, performance.now(), candidate, { reason: null, queries: [query], model: null });
          }}
        />
      </>
    );
  }

  if (phase.kind === "sending") {
    return (
      <Card>
        <div className={capture["progress"]} aria-hidden="true" />
        <p className={capture["note"]} role="status">
          {t(phase.via === "reference" ? "ask.ref.sending" : "ask.sending").replace("{n}", String(seconds))}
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

  if (phase.kind === "nomatch") {
    return (
      <>
        <EmptyState title={t("ask.nomatch.title")}>
          {t(`ask.nomatch.${phase.why}`)}
          {phase.reason !== null && ` ${t("ask.nomatch.reason").replace("{reason}", phase.reason)}`}
        </EmptyState>
        <ActionBar
          primary={<Button onClick={() => void sendGemini()}>{t("ask.nomatch.gemini")}</Button>}
          tertiary={
            <Button variant="text" onClick={() => setPhase({ kind: "setup" })}>
              {t("ask.change")}
            </Button>
          }
        />
      </>
    );
  }

  if (phase.kind === "failed") {
    return (
      <>
        <ErrorState title={t("ask.failedTitle")} {...(phase.fix === undefined ? {} : { action: <KeyFixLink to={phase.fix} /> })}>{phase.text}</ErrorState>
        {phase.detail !== undefined && <p className={capture["note"]}><code>{phase.detail}</code></p>}
        <ActionBar
          primary={<Button onClick={() => void (phase.via === "reference" ? sendReference() : sendGemini())}>{t("ask.retry")}</Button>}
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
  const common = !named ? t("ask.needName") : !online ? t("ask.offline") : null;
  const geminiProblem = common ?? (!anything ? t("ask.noTask") : null);
  const referenceProblem = common ?? (!available.reference ? t("ask.ref.full") : null);

  return (
    <>
      <p className={capture["note"]}>{t("ask.lead")}</p>
      <Field
        label={t("ask.describeField")}
        name="fill-describe"
        autoComplete="off"
        enterKeyHint="done"
        maxLength={DESCRIBE_MAX}
        value={described}
        onChange={(event) => setDescribed(event.target.value)}
        hint={t("ask.describeHint")}
      />
      {common !== null && (
        <Card level="container" role="status">
          <p className={capture["note"]}>{common}</p>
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
      <Card aria-labelledby="fill-ref">
        <h3 id="fill-ref" className={capture["cardTitle"]}>
          {t("ask.ref.title")}
        </h3>
        <p className={capture["note"]}>{t("ask.ref.body")}</p>
        {demo && <p className={capture["note"]}>{t("ask.ref.demo")}</p>}
        {common === null && referenceProblem !== null && <p className={capture["note"]}>{referenceProblem}</p>}
      </Card>
      <Card aria-labelledby="fill-tasks">
        <h3 id="fill-tasks" className={capture["cardTitle"]}>
          {t("ask.gem.title")}
        </h3>
        <p className={capture["note"]}>{t("ask.gem.body")}</p>
        <Switch checked={asked.fill} disabled={!available.fill} onChange={(fill) => setAsked({ ...asked, fill })}>
          {t("ask.task.fill")}
        </Switch>
        {!available.fill && <p className={capture["note"]}>{t("ask.task.fillNone")}</p>}
        <Switch checked={asked.correct} disabled={!available.correct} onChange={(correct) => setAsked({ ...asked, correct })}>
          {t("ask.task.correct")}
        </Switch>
        {!available.correct && <p className={capture["note"]}>{t("ask.task.correctNone")}</p>}
        {withPrice && (
          <Switch checked={asked.price} onChange={(price) => setAsked({ ...asked, price })}>
            {t("ask.task.price")}
          </Switch>
        )}
        {withPrice && form.priceAmount.trim() !== "" && <p className={capture["note"]}>{t("ask.task.priceHave")}</p>}
      </Card>
      <ActionBar
        primary={
          <Button disabled={referenceProblem !== null || key === "checking"} onClick={() => void sendReference()}>
            {t("ask.ref.go")}
          </Button>
        }
        secondary={
          <Button variant="tonal" disabled={geminiProblem !== null || key === "checking"} onClick={() => void sendGemini()}>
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

function Loaded({ answered, again, onApply, onClose }: { readonly answered: Answered; readonly again: boolean; readonly onApply: (applied: Applied) => void; readonly onClose: () => void }) {
  const t = useCatalog(FILL_MESSAGES);
  const built = useMemo(() => buildFillReview(answered.state), [answered]);
  if (!built.ok) return <ErrorState title={t("review.unreadableTitle")}>{t("review.unreadableBody")}</ErrorState>;
  return <Proposals answered={answered} again={again} review={built.value} onApply={onApply} onClose={onClose} />;
}

/**
 * What the AI proposed, one row each, every one selected. The person keeps the ones they want; Apply hands the editor
 * exactly those, written on the form as it is now (nothing is saved yet). What the person confirmed by hand is not offered,
 * only mentioned.
 */
function Proposals({ answered, again, review, onApply, onClose }: { readonly answered: Answered; readonly again: boolean; readonly review: FillReviewModel; readonly onApply: (applied: Applied) => void; readonly onClose: () => void }) {
  const t = useCatalog(FILL_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const tr = useCatalog(REFERENCE_MESSAGES);
  const { locale } = useLocale();
  const [problem, setProblem] = useState<string | null>(null);
  const words: Words = { food: tf, fill: t };

  // What every food proposal has in common is said once; a row keeps its own confidence or reason only when it differs.
  // A correction always keeps its own reason: it is the point of the row.
  const fills = review.rows.filter((row) => row.field !== "price" && row.kind === "fill" && row.from === "ai");
  const shared = <T,>(pick: (row: FillRow) => T | null): T | null => {
    const first = fills.length < 2 || fills[0] === undefined ? null : pick(fills[0]);
    return first !== null && fills.every((row) => pick(row) === first) ? first : null;
  };
  const sharedConfidence = shared((row) => row.confidence);
  const sharedReason = shared((row) => row.reason);
  const summary = [sharedConfidence === null ? null : t(`review.confidence.${sharedConfidence}`), sharedReason].filter((x) => x !== null).join(" · ");

  const show = (row: FillRow, value: unknown): string => valueText(row.field, value, locale, words);
  const warningText = (row: FillRow, warning: RowWarning): string =>
    warning.kind === "discordant"
      ? t("review.warn.discordant").replace("{a}", valueText(row.field, warning.a, locale, words)).replace("{b}", valueText(row.field, warning.b, locale, words))
      : t(`review.warn.incoherent.${warning.code}`);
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
      provenance: row.from === "reference" ? "derived" : "estimated",
      provenanceLabel: t(row.from === "reference" ? "review.provRef" : "review.prov"),
      warning: row.warning === null ? null : warningText(row, row.warning),
    };
  };

  const labels: FillReviewLabels = {
    title: t("review.listTitle"),
    counter: (selected, total) => t("review.counter").replace("{n}", String(selected)).replace("{total}", String(total)),
    acceptAll: t("review.acceptAll"),
    rejectAll: t("review.rejectAll"),
    apply: t("review.apply"),
    discard: t("review.discard"),
    empty: t("review.empty"),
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
  const source = review.source;
  const derived = source.via === "reference" ? source.match.candidate.derived.map((d) => tr(`ref.derived.${d}`)) : [];
  const lines = [
    ...(review.kept.length > 0 ? [t("review.kept").replace("{list}", keptList)] : []),
    ...review.notes.map((note) => t(`review.note.${note}`)),
    ...derived,
    ...(source.via === "reference" && source.match.density !== undefined ? [t("review.density").replace("{d}", numberFormat(locale, { maximumFractionDigits: 3 }).format(source.match.density))] : []),
    ...(source.via === "reference" && answered.demoKey ? [t("review.demoKey")] : []),
    ...(source.via === "gemini" ? [t(source.models.length > 1 ? "review.models.two" : "review.models.one")] : []),
  ];
  const seconds = numberFormat(locale, { maximumFractionDigits: 1 }).format(answered.ms / 1000);
  const models = source.via === "gemini" ? [...new Set(source.models)].join(" e ") : source.match.model;

  return (
    <>
      <p className={capture["note"]}>{t(source.via === "reference" ? "review.leadRef" : "review.lead")}</p>
      {again && <p className={capture["note"]}>{t("review.again")}</p>}
      {source.via === "reference" && (
        <Card level="container" aria-label={tr("ref.provider")}>
          <ReferenceSource reference={{ provider: "usda-fdc", id: source.match.candidate.id, name: source.match.candidate.name, dataType: source.match.candidate.dataType, accessedAt: review.today }} generic />
          {source.match.reason !== null && <p className={capture["note"]}>{t("review.refChosen").replace("{reason}", source.match.reason)}</p>}
        </Card>
      )}
      {source.via === "reference" && source.match.density === undefined && <OffCompare name={answered.state.form.name} per100={source.match.candidate.per100} />}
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
      <p className={capture["note"]}>{t(source.via === "reference" ? (source.match.model === null ? "review.refManual" : "review.refModel") : "review.model").replace("{model}", models ?? "").replace("{s}", seconds)}</p>
      {problem !== null && <Snackbar error>{problem}</Snackbar>}
    </>
  );
}
