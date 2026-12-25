import type { AssistantExchange, AssistantQuestionKind } from "@sinew/data";
import { ASSISTANT_CATEGORIES, ASSISTANT_MAX_QUESTION, buildAssistantContext, isMonth, shiftMonth, type AssistantCategory, type AssistantContext, type AssistantWords, type Month } from "@sinew/domain";
import { ActionBar, Button, Callout, Card, Chip, ConfirmAction, ErrorState, Field, List, ListItem, PageHeader, Section, SegmentedControl, Skeleton, Switch, Chevron } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { assistantInBackups, setAssistantInBackups } from "../../data/assistant-backup";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { dateTimeFormat } from "../../i18n/intl";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill, formatShortDay, todayIso } from "../checkin/format";
import { useInsightsFormat } from "../insights/format";
import { useJournal, useSoreness, useWellnessDays } from "../lifestyle/data";
import { LIFESTYLE_MESSAGES } from "../lifestyle/messages";
import { useBodyData } from "../progress/data";
import { useTrainingFormat } from "../training/format";
import { buildLog } from "../training/log";
import styles from "./Assistant.module.css";
import { assistantFacts } from "./facts";
import { GUIDED_SCREENS, guideOf, type GuidedScreen } from "./guides";
import { ASSISTANT_MESSAGES, type AssistantKey } from "./messages";
import { lastDays, lastMonth, monthPeriod } from "./period";
import { Review } from "./Review";
import { readDraft, useExchanges, writeDraft, type Draft } from "./store";

const KINDS = ["week", "month", "screen", "free"] as const satisfies readonly AssistantQuestionKind[];
const REVIEW = "#review";

export interface Question {
  readonly kind: AssistantQuestionKind;
  readonly question: string;
  readonly period: string | null;
  readonly screen: string | null;
}

export function Ask({ runtime, onRemove }: { readonly runtime: AppRuntime; readonly onRemove: (items: readonly AssistantExchange[]) => void }) {
  const t = useCatalog(ASSISTANT_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/more">{t("as.back")}</BackLink>} title={t("as.title")} subtitle={t("as.lead")} />
      <div className={styles["layout"]}>
        <div className={styles["column"]}>
          <Form runtime={runtime} />
          <Callout title={t("as.medicalTitle")}>{t("as.medical")}</Callout>
        </div>
        <History runtime={runtime} onRemove={onRemove} />
      </div>
    </>
  );
}

function Form({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(ASSISTANT_MESSAGES);
  const lifestyle = useCatalog(LIFESTYLE_MESSAGES);
  const { locale } = useLocale();
  const f = useInsightsFormat();
  const training = useTrainingFormat();
  const navigate = useNavigate();
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const body = useBodyData(runtime);
  const wellness = useWellnessDays(runtime);
  const soreness = useSoreness(runtime);
  const journal = useJournal(runtime);
  const [draft, setDraft] = useState<Draft>(readDraft);
  // Never remembered and never on by itself: the person's own words leave only when ticked for this question.
  const [includeNotes, setIncludeNotes] = useState(false);
  const [asked, setAsked] = useState(false);

  // The kind of question and its period are in the address: a link can prepare them, and reload keeps them.
  const kind: AssistantQuestionKind = KINDS.find((k) => k === params.get("ask")) ?? "week";
  const today = todayIso(runtime.data.ctx.now());
  const latest = lastMonth(today);
  const rawMonth = params.get("m");
  const month: Month = isMonth(rawMonth) && rawMonth <= latest ? rawMonth : latest;
  const days = params.get("days") === "28" ? 28 : 7;
  const guided: GuidedScreen = GUIDED_SCREENS.find((s) => s === params.get("screen")) ?? "insights";
  const set = (key: string, value: string): void => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next, { replace: true });
  };
  const change = (next: Partial<Draft>): void => {
    const made = { ...draft, ...next };
    setDraft(made);
    writeDraft(made);
  };

  const period = useMemo(() => (kind === "screen" ? null : kind === "month" ? monthPeriod(today, month) : lastDays(today, kind === "free" ? days : 7)), [kind, today, month, days]);
  const periodText = period === null ? null : `${formatShortDay(period.now.from, locale)} – ${formatShortDay(period.now.to, locale)} ${period.now.to.slice(0, 4)}`;
  const ready = body.status === "ready" && wellness.status === "ready" && soreness.status === "ready" && journal.status === "ready";
  const facts = useMemo(() => {
    if (period === null) return [];
    if (body.status !== "ready" || wellness.status !== "ready" || soreness.status !== "ready" || journal.status !== "ready") return [];
    const entries = buildLog(body.data.sessions, body.data.activities).entries;
    return assistantFacts({ body: body.data, wellness: wellness.days, soreness: [...soreness.days.values()], journal: journal.entries, entries }, period, {
      f,
      tf: (key, values = {}) => fill(t(key), values),
      sport: training.sport,
      group: (g) => lifestyle(`sr.group.${g}`),
    });
  }, [period, body, wellness, soreness, journal, f, t, training, lifestyle]);

  const question = kind === "free" ? draft.question.trim() : t(`as.q.${kind}`);
  const context = useMemo<AssistantContext | null>(() => {
    if (facts === null) return null;
    const words: AssistantWords = { question: t("as.w.question"), period: t("as.w.period"), figures: t("as.w.figures"), notes: t("as.w.notes"), screen: t("as.w.screen"), noFigures: t("as.w.noFigures") };
    const notes = period === null || journal.status !== "ready" ? [] : journal.entries.filter((e) => e.day >= period.now.from && e.day <= period.now.to).map((e) => ({ day: e.day, text: e.text }));
    return buildAssistantContext(
      { question, period: periodText, categories: kind === "screen" ? [] : draft.categories, facts, notes, includeNotes, screen: kind === "screen" ? { name: t(`as.to.${guided}`), texts: guideOf(guided, locale) } : null },
      words,
    );
  }, [facts, period, periodText, journal, question, kind, draft.categories, includeNotes, guided, locale, t]);

  if (body.status === "failed" || wellness.status === "failed" || soreness.status === "failed" || journal.status === "failed" || context === null) return <ErrorState retry title={t("as.failed")}>{t("as.failedBody")}</ErrorState>;
  if (!ready) return <Skeleton height="20rem" />;

  const noQuestion = question === "";
  const noData = kind !== "screen" && draft.categories.length === 0;
  const toggle = (category: AssistantCategory, on: boolean): void => {
    change({ categories: ASSISTANT_CATEGORIES.filter((c) => (c === category ? on : draft.categories.includes(c))) });
    if (category === "wellbeing" && !on) setIncludeNotes(false);
  };
  const review = (): void => {
    setAsked(true);
    if (!noQuestion && !noData) void navigate({ search: location.search, hash: REVIEW }, { state: { opened: true } });
  };
  const close = (): void => {
    if ((location.state as { opened?: boolean } | null)?.opened === true) void navigate(-1);
    else void navigate({ search: location.search }, { replace: true });
  };
  const monthName = dateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));

  return (
    <>
      <Card>
        <form
          className={styles["form"]}
          onSubmit={(event) => {
            event.preventDefault();
            review();
          }}
        >
          <SegmentedControl label={t("as.ask")} layout="fill" value={kind} options={KINDS.map((k) => ({ value: k, label: t(`as.kind.${k}`) }))} onChange={(k) => set("ask", k)} />
          {kind === "free" && (
            <Field
              label={t("as.question")}
              hint={t("as.questionHint")}
              maxLength={ASSISTANT_MAX_QUESTION}
              autoComplete="off"
              value={draft.question}
              onChange={(event) => change({ question: event.target.value })}
              {...(asked && noQuestion ? { error: t("as.questionMissing") } : {})}
            />
          )}
          {kind === "free" && <SegmentedControl label={t("as.period")} value={String(days)} options={(["7", "28"] as const).map((d) => ({ value: d, label: t(`as.period.${d}`) }))} onChange={(d) => set("days", d)} />}
          {kind === "month" && (
            <div className={styles["monthNav"]}>
              <Button variant="tonal" aria-label={t("as.prev")} onClick={() => set("m", shiftMonth(month, -1))}>
                ‹
              </Button>
              <p className={styles["monthName"]} aria-live="polite">
                {monthName}
              </p>
              <Button variant="tonal" aria-label={t("as.next")} disabled={month >= latest} onClick={() => set("m", shiftMonth(month, 1))}>
                ›
              </Button>
            </div>
          )}
          {kind === "screen" ? (
            <div className={styles["group"]}>
              <SegmentedControl label={t("as.screen")} value={guided} options={GUIDED_SCREENS.map((s) => ({ value: s, label: t(`as.to.${s}`) }))} onChange={(s) => set("screen", s)} />
              <p className={styles["note"]}>{t("as.screenHint")}</p>
            </div>
          ) : (
            <fieldset className={styles["group"]}>
              <legend className={styles["legend"]}>{t("as.data")}</legend>
              <div className={styles["chips"]}>
                {ASSISTANT_CATEGORIES.map((c) => (
                  <Chip key={c} selected={draft.categories.includes(c)} onToggle={(on) => toggle(c, on)}>
                    {t(`as.cat.${c}`)}
                  </Chip>
                ))}
              </div>
              {asked && noData ? (
                <p className={styles["problem"]} role="alert">
                  {t("as.dataMissing")}
                </p>
              ) : (
                <p className={styles["note"]}>
                  {periodText} · {t("as.dataHint")}
                </p>
              )}
              {draft.categories.includes("wellbeing") && (
                <div>
                  <Switch checked={includeNotes} onChange={setIncludeNotes}>
                    {t("as.notes")}
                  </Switch>
                  <p className={styles["note"]}>{t("as.notesHint")}</p>
                </div>
              )}
            </fieldset>
          )}
          <ActionBar primary={<Button type="submit">{t("as.review")}</Button>} />
        </form>
      </Card>
      {location.hash === REVIEW && !noQuestion && !noData && <Review runtime={runtime} context={context} question={{ kind, question, period: periodText, screen: kind === "screen" ? t(`as.to.${guided}`) : null }} onClose={close} />}
    </>
  );
}

function History({ runtime, onRemove }: { readonly runtime: AppRuntime; readonly onRemove: (items: readonly AssistantExchange[]) => void }) {
  const t = useCatalog(ASSISTANT_MESSAGES);
  const { locale } = useLocale();
  const exchanges = useExchanges(runtime);
  const [inBackups, setInBackups] = useState(assistantInBackups);
  if (exchanges.status === "loading") return <Skeleton height="8rem" />;
  if (exchanges.status === "failed") return <ErrorState retry title={t("as.failed")}>{t("as.failedBody")}</ErrorState>;
  const { items, unreadable } = exchanges;
  if (items.length === 0 && unreadable === 0) {
    return (
      <Section title={t("as.history")}>
        <p className={styles["note"]}>{t("as.historyEmpty")}</p>
      </Section>
    );
  }
  const when = dateTimeFormat(locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return (
    <Section title={t("as.history")}>
      <div className={styles["column"]}>
        {items.length > 0 && (
          <List label={t("as.history")}>
            {items.map((item) => (
              <ListItem
                key={item.id}
                title={
                  <Link to={`/assistant/${item.id}`} className={styles["clamp"]}>
                    {titleOf(item, t)}
                  </Link>
                }
                description={[when.format(item.askedAtMs), ...(item.period === null ? [] : [item.period])].join(" · ")}
                action={<Chevron />}
              />
            ))}
          </List>
        )}
        {unreadable > 0 && <p className={styles["note"]}>{fill(t("as.unreadable"), { count: unreadable })}</p>}
        {items.length > 0 && (
          <Card>
            <div>
              <Switch
                checked={inBackups}
                onChange={(on) => {
                  setAssistantInBackups(on);
                  setInBackups(on);
                }}
              >
                {t("as.backup")}
              </Switch>
              <p className={styles["note"]}>{t("as.backupHint")}</p>
            </div>
            <div>
              <ConfirmAction label={t("as.clear")} prompt={t("as.clearPrompt")} confirmLabel={t("as.delete")} cancelLabel={t("as.cancel")} onConfirm={() => onRemove(items)} />
            </div>
          </Card>
        )}
      </div>
    </Section>
  );
}

/** A question of the person in their own words; the prepared ones by what they are about, which is shorter than their text. */
export function titleOf(item: AssistantExchange, t: (key: AssistantKey) => string): string {
  return item.kind === "free" ? item.question : (item.screen ?? t(`as.kind.${item.kind}`));
}
