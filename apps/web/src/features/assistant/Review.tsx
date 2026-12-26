import { parseAssistantAnswer, refusedResult, type AssistantExchange } from "@sinew/data";
import { estimateTokens, type AssistantContext } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Callout, Disclosure, Facts, Section, Sheet } from "@sinew/ui";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { numberFormat } from "../../i18n/intl";
import { AI_KEYS_PATH } from "../ai/keys-paths";
import { useAiClient } from "../ai/AiClientContext";
import { aiErrorKey, AI_MESSAGES } from "../ai/messages";
import type { AiService } from "../ai/services";
import { fill } from "../checkin/format";
import type { Question } from "./Ask";
import styles from "./Assistant.module.css";
import { ASSISTANT_MESSAGES } from "./messages";
import { saveExchange } from "./store";

const MAX_ANSWER_TOKENS = 4096;

interface ReviewProps {
  readonly runtime: AppRuntime;
  readonly context: AssistantContext;
  readonly question: Question;
  readonly onClose: () => void;
}

/**
 * `#review`: exactly what leaves the device, to whom and about how much it counts. The button is the consent, and one consent is ONE request:
 * after a failure nothing goes out by itself, to another model either.
 */
export function Review({ runtime, context, question, onClose }: ReviewProps) {
  const t = useCatalog(ASSISTANT_MESSAGES);
  const ta = useCatalog(AI_MESSAGES);
  const { locale } = useLocale();
  const client = useAiClient(runtime);
  const navigate = useNavigate();
  const [services, setServices] = useState<readonly AiService[] | null>(null);
  const [turn, setTurn] = useState(0);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const stopper = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    void client.services().then(
      (found) => alive && setServices(found),
      () => alive && setServices([]),
    );
    return () => {
      alive = false;
    };
  }, [client]);
  // Nothing goes on after the sheet is closed.
  useEffect(() => () => stopper.current?.abort(), []);

  const system = t("as.system");
  const service = services === null || services.length === 0 ? undefined : services[turn % services.length];
  const number = numberFormat(locale, { maximumFractionDigits: 0 });

  async function send(to: AiService): Promise<void> {
    const controller = new AbortController();
    stopper.current = controller;
    setSending(true);
    setProblem(null);
    const answer = await client.complete(to, { system, text: context.text, images: [], thinkingLevel: "low", maxOutputTokens: MAX_ANSWER_TOKENS, signal: controller.signal });
    if (stopper.current !== controller || controller.signal.aborted) return;
    if (!answer.ok) {
      setSending(false);
      setProblem(ta(aiErrorKey(answer.error)));
      setTurn((n) => n + 1);
      return;
    }
    const read = parseAssistantAnswer(answer.value.text, context);
    const { ctx } = runtime.data;
    const exchange: AssistantExchange = {
      id: ctx.newId(),
      askedAtMs: ctx.now(),
      ...question,
      sent: context.text,
      model: answer.value.model,
      tokens: answer.value.tokens ?? null,
      facts: context.facts.map((fact) => ({ ...fact })),
      result: read.ok ? (JSON.parse(JSON.stringify(read.value)) as AssistantExchange["result"]) : refusedResult(read.error, answer.value.text),
    };
    if (await saveExchange(runtime, exchange)) void navigate(`/assistant/${exchange.id}`, { replace: true });
    else {
      setSending(false);
      setProblem(t("as.rv.saveFailed"));
    }
  }

  function stop(): void {
    stopper.current?.abort();
    setSending(false);
    setProblem(ta("error.aborted"));
  }

  const actions =
    services === null ? undefined : service === undefined ? (
      <ActionBar
        primary={
          <Link to={AI_KEYS_PATH} className={buttonClassName("filled")}>
            {t("as.rv.key")}
          </Link>
        }
      />
    ) : (
      <ActionBar
        primary={
          <Button busy={sending} onClick={() => void send(service)}>
            {sending ? t("as.rv.sending") : t("as.rv.send")}
          </Button>
        }
        {...(sending
          ? {
              tertiary: (
                <Button variant="text" onClick={stop}>
                  {t("as.rv.stop")}
                </Button>
              ),
            }
          : {})}
      />
    );

  return (
    <Sheet title={t("as.rv.title")} closeLabel={t("as.rv.close")} onClose={onClose} {...(actions === undefined ? {} : { actions })}>
      <div className={styles["column"]}>
        {problem !== null && (
          <div role="alert">
            <Callout title={t("as.rv.failed")}>
              {problem}
              {service !== undefined && (services?.length ?? 0) > 1 && ` ${fill(t("as.rv.nextModel"), { model: service.model })}`}
            </Callout>
          </div>
        )}
        {services !== null && service === undefined && <Callout>{t("as.rv.noKey")}</Callout>}
        <Facts
          items={[
            { label: t("as.rv.to"), value: t("as.rv.toValue") },
            ...(service === undefined ? [] : [{ label: t("as.rv.model"), value: service.model }]),
            { label: t("as.rv.tokens"), value: fill(t("as.rv.tokensValue"), { in: number.format(estimateTokens(system) + estimateTokens(context.text)), out: number.format(MAX_ANSWER_TOKENS) }) },
          ]}
        />
        <Section title={t("as.rv.text")}>
          <pre className={styles["exact"]} data-testid="exact-text">
            {context.text}
          </pre>
        </Section>
        {context.notesLeftOut > 0 && <p className={styles["note"]}>{fill(t("as.rv.leftOut"), { n: context.notesLeftOut })}</p>}
        <Disclosure title={t("as.rv.system")}>
          <pre className={styles["exact"]}>{system}</pre>
        </Disclosure>
        <p className={styles["note"]}>{t("as.rv.google")}</p>
        <p className={styles["note"]}>{t("as.rv.tokensNote")}</p>
      </div>
    </Sheet>
  );
}
