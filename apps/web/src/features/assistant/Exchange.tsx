import type { AssistantExchange, AssistantScreen } from "@sinew/data";
import type { AssistantSegment } from "@sinew/domain";
import { Callout, Card, ConfirmAction, Disclosure, EmptyState, ErrorState, Facts, List, ListItem, PageHeader, ProvenanceBadge, Section, Skeleton, buttonClassName } from "@sinew/ui";
import { Link, useParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { dateTimeFormat, numberFormat } from "../../i18n/intl";
import { useLocale } from "../../i18n/LocaleProvider";
import { fill } from "../checkin/format";
import { titleOf } from "./Ask";
import styles from "./Assistant.module.css";
import { ASSISTANT_MESSAGES } from "./messages";
import { useExchanges } from "./store";

const SCREEN_PATHS: Readonly<Record<AssistantScreen, string>> = {
  meals: "/meals",
  checkin: "/checkin",
  journal: "/progress/journal",
  wellbeing: "/progress/wellbeing",
  soreness: "/progress/soreness",
  recap: "/progress/recap",
  insights: "/progress/insights",
  training: "/training",
  energy: "/energy",
};

type Shown = ReadonlyMap<string, string>;

/** The words are the model's, the figures are the app's: they come from the exchange, never from the answer. */
function Words({ text, shown }: { readonly text: readonly AssistantSegment[]; readonly shown: Shown }) {
  return text.map((part, i) => ("ref" in part ? <strong key={i}>{shown.get(part.ref)}</strong> : <span key={i}>{part.text}</span>));
}

export function Exchange({ runtime, onRemove }: { readonly runtime: AppRuntime; readonly onRemove: (item: AssistantExchange) => void }) {
  const t = useCatalog(ASSISTANT_MESSAGES);
  const { locale } = useLocale();
  const { id } = useParams();
  const exchanges = useExchanges(runtime);
  const back = <BackLink to="/assistant">{t("as.ex.back")}</BackLink>;
  if (exchanges.status === "loading") return <Skeleton height="20rem" />;
  if (exchanges.status === "failed") return <ErrorState retry title={t("as.failed")}>{t("as.failedBody")}</ErrorState>;
  const item = exchanges.items.find((e) => e.id === id);
  if (item === undefined) {
    return (
      <>
        <PageHeader back={back} title={t("as.title")} />
        <EmptyState title={t("as.ex.missing")}>{t("as.ex.missingBody")}</EmptyState>
      </>
    );
  }
  const when = dateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(item.askedAtMs);
  return (
    <>
      <PageHeader back={back} title={titleOf(item, t)} subtitle={[when, ...(item.period === null ? [] : [item.period])].join(" · ")} />
      <div className={styles["layout"]}>
        <div className={styles["column"]}>
          <Answer item={item} />
          <Callout title={t("as.medicalTitle")}>{t("as.medical")}</Callout>
        </div>
        <div className={styles["column"]}>
          <Sources item={item} />
          <Disclosure title={t("as.ex.sent")}>
            <div className={styles["column"]}>
              <Facts
                items={[
                  { label: t("as.ex.model"), value: item.model },
                  { label: t("as.ex.tokens"), value: item.tokens === null ? t("as.ex.tokensUnknown") : numberFormat(locale, { maximumFractionDigits: 0 }).format(item.tokens) },
                ]}
              />
              <pre className={styles["exact"]}>{item.sent}</pre>
            </div>
          </Disclosure>
          <div>
            <ConfirmAction label={t("as.delete")} prompt={t("as.deletePrompt")} confirmLabel={t("as.delete")} cancelLabel={t("as.cancel")} onConfirm={() => onRemove(item)} />
          </div>
        </div>
      </div>
    </>
  );
}

function Answer({ item }: { readonly item: AssistantExchange }) {
  const t = useCatalog(ASSISTANT_MESSAGES);
  const { result } = item;
  if (result.status === "no-data") return <EmptyState title={t("as.ex.noData")}>{t("as.ex.noDataBody")}</EmptyState>;
  if (result.status === "medical") return <EmptyState title={t("as.ex.medical")}>{t("as.ex.medicalBody")}</EmptyState>;
  if (result.status === "refused") {
    return (
      <>
        <ErrorState title={t("as.ex.refused")}>{t(`as.refusal.${result.reason}`)}</ErrorState>
        {result.raw.trim() !== "" && (
          <Disclosure title={t("as.ex.raw")}>
            <pre className={styles["exact"]}>{result.raw}</pre>
          </Disclosure>
        )}
      </>
    );
  }
  const shown: Shown = new Map(item.facts.map((f) => [f.ref, f.shown]));
  return (
    <>
      <Card role="region" aria-label={t("as.ex.answer")}>
        <div className={styles["answer"]}>
          {result.paragraphs.map((text, i) => (
            <p key={i}>
              <Words text={text} shown={shown} />
            </p>
          ))}
        </div>
      </Card>
      {result.proposals.length > 0 && (
        <Section title={t("as.ex.proposals")} description={t("as.ex.proposalsHint")}>
          <div className={styles["column"]}>
            {result.proposals.map((proposal, i) => (
              <Card key={i}>
                <p className={styles["proposal"]}>
                  <Words text={proposal.text} shown={shown} />
                </p>
                <div>
                  <Link to={SCREEN_PATHS[proposal.screen]} className={buttonClassName("tonal")}>
                    {fill(t("as.ex.open"), { screen: t(`as.to.${proposal.screen}`) })}
                  </Link>
                </div>
              </Card>
            ))}
          </div>
        </Section>
      )}
    </>
  );
}

/** Only the figures the answer names, each once. */
function Sources({ item }: { readonly item: AssistantExchange }) {
  const t = useCatalog(ASSISTANT_MESSAGES);
  if (item.result.status !== "answered") return null;
  const named = new Set([...item.result.paragraphs, ...item.result.proposals.map((p) => p.text)].flat().flatMap((s) => ("ref" in s ? [s.ref] : [])));
  const facts = item.facts.filter((f) => named.has(f.ref));
  if (facts.length === 0) return null;
  return (
    <Section title={t("as.ex.sources")} description={t("as.ex.sourcesHint")}>
      <List label={t("as.ex.sources")}>
        {facts.map((f) => (
          <ListItem
            key={f.ref}
            title={f.label}
            description={
              <>
                {f.basis} <ProvenanceBadge provenance={f.provenance} label={t(`as.prov.${f.provenance}`)} />
              </>
            }
            value={f.shown}
          />
        ))}
      </List>
    </Section>
  );
}
