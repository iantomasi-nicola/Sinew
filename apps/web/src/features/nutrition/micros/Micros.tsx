import { addDays, isMicroKey, MICRO_KEYS, microReport, type MicroIntake, type MicroVerdict } from "@sinew/domain";
import type { MicroReferenceValue } from "@sinew/science";
import { Callout, Card, Disclosure, Chevron, EmptyState, ErrorState, Facts, List, ListItem, Metric, MetricGrid, PageHeader, Section, SegmentedControl, Sheet, Skeleton, Split } from "@sinew/ui";
import { useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { fill, useFormat, type Format } from "../../pantry/format";
import { useToday } from "../../pantry/useKitchen";
import styles from "../Nutrition.module.css";
import { MICRO_MESSAGES, nutrientKey } from "./messages";
import { byVerdict, microAmount, referencesFor, useMicroData, VERDICTS, type MicroData } from "./model";

/** How many foods to complete are listed: the ones that matter most for the figures. */
const TO_COMPLETE = 8;
const COMPLETE_ENOUGH = 0.995;

/** `/meals/micros`: the vitamins and minerals of the logged meals, against the European reference values. */
export function Micros() {
  return <WithRuntime>{(runtime) => <Loader runtime={runtime} />}</WithRuntime>;
}

function Loader({ runtime }: { readonly runtime: AppRuntime }) {
  const format = useFormat();
  const state = useMicroData(runtime);
  if (state.status === "failed") return <ErrorState retry title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;
  return <Screen runtime={runtime} data={state.data} />;
}

const referenceText = (format: Format, r: MicroReferenceValue): string => (r.low === r.high ? microAmount(format, r.key, r.low) : `${microAmount(format, r.key, r.low).replace(/ \S+$/, "")}–${microAmount(format, r.key, r.high)}`);

function Screen({ runtime, data }: { readonly runtime: AppRuntime; readonly data: MicroData }) {
  const t = useCatalog(MICRO_MESSAGES);
  const format = useFormat();
  const navigate = useNavigate();
  const today = useToday(runtime);
  const [params, setParams] = useSearchParams();
  const days = params.get("days") === "30" ? 30 : 7;
  const report = useMemo(() => microReport(data.meals, data.foods, data.recipes, data.micros, addDays(today, 1 - days), today), [data, today, days]);
  const references = useMemo(() => referencesFor(data.profile, today), [data, today]);
  if (!report.ok) return <ErrorState retry title={format.t("loading.failed")}>{report.error}</ErrorState>;

  const { intakes, loggedDays, incomplete } = report.value;
  const unreadable = report.value.unreadable + data.unreadableMeals;
  const search = (sheet: string | null): string => {
    const next = new URLSearchParams();
    if (days === 30) next.set("days", "30");
    if (sheet !== null) next.set("sheet", sheet);
    return `?${next.toString()}`;
  };
  const known = intakes.filter((i) => i.perDay !== null);
  const intakeText = (i: MicroIntake): string => (i.perDay === null ? t("micro.noData") : i.coverage < COMPLETE_ENOUGH ? fill(t("micro.atLeast"), { value: microAmount(format, i.key, i.perDay) }) : microAmount(format, i.key, i.perDay));

  const row = (i: MicroIntake) => {
    const reference = references.kind === "ok" ? references.byKey.get(i.key) : undefined;
    return (
      <ListItem
        key={i.key}
        title={<Link to={search(i.key)}>{t(nutrientKey(i.key))}</Link>}
        value={intakeText(i)}
        {...(reference === undefined ? {} : { valueNote: fill(t("micro.of"), { reference: referenceText(format, reference) }) })}
      />
    );
  };
  const note = (verdict: MicroVerdict): string | null => (verdict === "below" ? t("micro.belowNote") : null);

  const aside = (
    <Card>
      <SegmentedControl
        layout="fill"
        label={t("micro.period")}
        value={String(days)}
        options={[
          { value: "7", label: t("micro.days7") },
          { value: "30", label: t("micro.days30") },
        ]}
        onChange={(value) => setParams(value === "30" ? { days: "30" } : {}, { replace: true })}
      />
      <MetricGrid>
        <Metric label={t("micro.logged")} value={String(loggedDays)} note={fill(t("micro.loggedOf"), { days: String(days) })} />
        <Metric label={t("micro.known")} value={String(known.length)} note={fill(t("micro.knownOf"), { count: String(MICRO_KEYS.length) })} />
      </MetricGrid>
      <p className={styles["note"]}>{t("micro.caveat")}</p>
      {unreadable > 0 && <p className={styles["note"]}>{fill(t("micro.unreadable"), { count: String(unreadable) })}</p>}
    </Card>
  );

  const groups = references.kind === "ok" ? byVerdict(report.value, references.byKey) : null;
  const openKey = params.get("sheet");
  const open = isMicroKey(openKey) ? intakes.find((i) => i.key === openKey) : undefined;

  return (
    <>
      <PageHeader back={<BackLink to="/more">{t("micro.back")}</BackLink>} title={t("micro.title")} subtitle={t("micro.lead")} />
      <Split aside={aside}>
        {loggedDays === 0 ? (
          <EmptyState title={t("micro.empty")}>{t("micro.emptyBody")}</EmptyState>
        ) : (
          <>
            {references.kind === "profile" && (
              <Callout>
                {t("micro.needProfile")} <Link to="/energy/profile">{t("micro.openProfile")}</Link>
              </Callout>
            )}
            {references.kind === "minor" && <Callout>{t("micro.minor")}</Callout>}
            {groups === null ? (
              <Section title={t("micro.group.none")}>
                <List label={t("micro.group.none")}>{intakes.map(row)}</List>
              </Section>
            ) : (
              VERDICTS.map((verdict) => {
                const rows = groups.get(verdict) ?? [];
                const why = note(verdict);
                // Most nutrients of a new diary have no data: a long column of «n.d.» stays closed, behind its count.
                if (verdict === "unknown" && rows.length > 0) {
                  return (
                    <Disclosure key={verdict} title={t("micro.group.unknown")} meta={String(rows.length)}>
                      <p className={styles["note"]}>{t("micro.unknownNote")}</p>
                      <List label={t("micro.group.unknown")}>{rows.map(row)}</List>
                    </Disclosure>
                  );
                }
                return (
                  rows.length > 0 && (
                    <Section key={verdict} title={t(`micro.group.${verdict}`)} {...(why === null ? {} : { description: why })}>
                      <List label={t(`micro.group.${verdict}`)}>{rows.map(row)}</List>
                    </Section>
                  )
                );
              })
            )}
            {incomplete.length > 0 && (
              <Section title={t("micro.complete")} description={t("micro.completeBody")}>
                <List label={t("micro.complete")}>
                  {incomplete.slice(0, TO_COMPLETE).map((food) => (
                    <ListItem
                      key={food.foodId}
                      title={<Link to={`/meals/micros/${food.foodId}`}>{data.foods.get(food.foodId)?.name ?? food.foodId}</Link>}
                      description={fill(t("micro.values"), { known: String(food.known), count: String(MICRO_KEYS.length) })}
                      action={<Chevron />}
                    />
                  ))}
                </List>
              </Section>
            )}
          </>
        )}
      </Split>
      {open !== undefined && (
        <Detail intake={open} text={intakeText(open)} reference={references.kind === "ok" ? references.byKey.get(open.key) : undefined} data={data} format={format} onClose={() => void navigate(search(null), { replace: true })} />
      )}
    </>
  );
}

interface DetailProps {
  readonly intake: MicroIntake;
  readonly text: string;
  readonly reference: MicroReferenceValue | undefined;
  readonly data: MicroData;
  readonly format: Format;
  readonly onClose: () => void;
}

/** One nutrient: the reference with its kind and source, how much of the diet has the datum, and the foods that bring it. */
function Detail({ intake, text, reference, data, format, onClose }: DetailProps) {
  const t = useCatalog(MICRO_MESSAGES);
  return (
    <Sheet title={t(nutrientKey(intake.key))} closeLabel={t("micro.close")} onClose={onClose}>
      <Facts
        items={[
          { label: t("micro.intake"), value: intake.perDay === null ? text : fill(t("micro.perDay"), { value: text }) },
          { label: t("micro.coverage"), value: `${format.number(intake.coverage * 100, 0)}%` },
          ...(reference === undefined ? [] : [{ label: `${t("micro.reference")} (${t(`micro.kind.${reference.kind}`)})`, value: referenceText(format, reference) }]),
          ...(reference?.upper === undefined ? [] : [{ label: t("micro.upper"), value: microAmount(format, intake.key, reference.upper) }]),
        ]}
      />
      {reference !== undefined && (
        <p className={styles["note"]}>
          {reference.kind === "AI" && `${t("micro.kindNote.AI")} `}
          {reference.rangeReason !== undefined && `${t(`micro.range.${reference.rangeReason}`)} `}
          <a href={`https://doi.org/${reference.doi}`} target="_blank" rel="noreferrer">
            {t("micro.source")}
          </a>
        </p>
      )}
      <Section title={t("micro.sources")}>
        {intake.sources.length === 0 ? (
          <p className={styles["note"]}>{t("micro.noSources")}</p>
        ) : (
          <List label={t("micro.sources")}>
            {intake.sources.slice(0, TO_COMPLETE).map((s) => (
              <ListItem key={s.foodId} title={data.foods.get(s.foodId)?.name ?? s.foodId} value={microAmount(format, intake.key, s.amount)} />
            ))}
          </List>
        )}
      </Section>
    </Sheet>
  );
}
