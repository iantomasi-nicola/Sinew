import { LEGACY_TARGET_COLLECTIONS, type LegacyImportPlan } from "@sinew/data";
import { ActionBar, Button, buttonClassName, Callout, Chip, Disclosure, EmptyState, ErrorState, Facts, List, ListItem, Section, SegmentedControl, Skeleton, Split } from "@sinew/ui";
import { Link, Navigate } from "react-router";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { Comparison } from "./Comparison";
import { useFlow, type Check } from "./flow";
import styles from "./Import.module.css";
import { fill, IMPORT_MESSAGES, labelOf, type ImportKey } from "./messages";
import { groupRows, slug, type CodeGroup } from "./report";
import { numberFormat } from "../../i18n/intl";

const DETAIL_LIMIT = 100;
/** The tolerances offered above Engine's point value, in percent (the planner accepts any value up to its maximum). */
const TOLERANCE_CHOICES: readonly number[] = [0, 5, 10, 15];

/** `/import/preview` — step 2: what would come in, what would be left out and why, nothing written. */
export function Preview() {
  const flow = useFlow();
  if (flow.plan === null || flow.source === null) return <Navigate to="/import" replace state={{ lost: true }} />;
  return <PreviewBody plan={flow.plan} />;
}

function PreviewBody({ plan }: { readonly plan: LegacyImportPlan }) {
  const t = useCatalog(IMPORT_MESSAGES);
  const { locale } = useLocale();
  const flow = useFlow();
  const source = flow.source;
  const number = numberFormat(locale);
  const rows = LEGACY_TARGET_COLLECTIONS.filter((c) => plan.counts[c] > 0);
  const total = rows.reduce((sum, c) => sum + plan.counts[c], 0);
  const quarantine = groupRows(plan.quarantine.map((q) => ({ path: q.path, text: q.reason })));
  const hasWeightsQuestion = flow.weights === "manual" || quarantine.groups.some((g) => g.code === "weight-origin");
  const empty = total === 0 && plan.quarantine.length === 0 && plan.photos.length === 0;
  const differing = plan.parity.filter((p) => !p.matches);
  const matching = plan.parity.filter((p) => p.matches);
  const missingPhotos = quarantine.groups.filter((g) => g.code === "photo-missing").reduce((sum, g) => sum + g.count, 0);
  const entries = plan.dayParity.reduce((sum, d) => sum + d.quarantinedEntries, 0);

  if (empty) {
    return (
      <EmptyState
        title={t("preview.empty")}
        action={
          <Link className={buttonClassName("tonal")} to="/import">
            {t("choose.again")}
          </Link>
        }
      >
        {t("preview.emptyBody")}
      </EmptyState>
    );
  }

  const groupsList = (groups: readonly CodeGroup[], label: string) => (
    <List label={label}>
      {groups.map((g) => (
        <ListItem
          key={`${g.area}/${g.code}`}
          title={labelOf(t, "reason", g.code)}
          description={`${labelOf(t, "area", g.area)} · ${fill(t("preview.actionLabel"), { action: labelOf(t, "action", g.code) })}`}
          value={number.format(g.count)}
        />
      ))}
    </List>
  );

  const aside = (
    <div className={styles["stack"]}>
      <Section title={t("preview.file")}>
        <Facts
          items={[
            { label: t("preview.fileName"), value: source?.name ?? "" },
            { label: t("preview.fileSize"), value: `${numberFormat(locale, { maximumFractionDigits: 1 }).format((source?.size ?? 0) / 1000)} kB` },
            { label: t("preview.fileSource"), value: fill(t("preview.fileSourceValue"), { app: plan.source.app ?? "?", version: plan.source.version ?? "?" }) },
            ...(plan.source.exported === null ? [] : [{ label: t("preview.fileExported"), value: plan.source.exported.slice(0, 10) }]),
          ]}
        />
      </Section>
      <Section title={t("preview.here")} description={t("preview.hereBody")}>
        <HereFacts check={flow.check} onRetry={flow.recheck} />
      </Section>
      {(plan.settings.candidates.length > 0 || plan.settings.smart) && (
        <Section title={t("preview.targets")} description={t(plan.settings.smart ? "preview.targetsSmart" : "preview.targetsBody")}>
          {plan.settings.candidates.length > 0 && (
            <List label={t("preview.targets")}>
              {plan.settings.candidates.map((c) => (
                <ListItem
                  key={c.id}
                  title={c.kind === "week" ? t("preview.targetsWeek") : fill(t("preview.targetsType"), { name: c.name === "" ? c.id.slice(5) : c.name })}
                  description={fill(t("preview.targetsMacros"), { kcal: number.format(c.kcal), p: number.format(c.protein), c: number.format(c.carbs), f: number.format(c.fat) })}
                  action={
                    <Chip selected={flow.targets === c.id} onToggle={() => flow.setTargets(c.id)}>
                      {t(flow.targets === c.id ? "preview.targetsChosen" : "preview.targetsChoose")}
                    </Chip>
                  }
                />
              ))}
              <ListItem
                title={t("preview.targetsNone")}
                action={
                  <Chip selected={flow.targets === "none"} onToggle={() => flow.setTargets("none")}>
                    {t(flow.targets === "none" ? "preview.targetsChosen" : "preview.targetsChoose")}
                  </Chip>
                }
              />
            </List>
          )}
          {plan.settings.chosen !== null && (
            <div className={styles["stack"]}>
              <p className={styles["lead"]}>{fill(t(plan.settings.tolerancePercent === 0 ? "preview.toleranceExactBody" : "preview.toleranceBody"), { percent: plan.settings.tolerancePercent })}</p>
              <SegmentedControl
                label={t("preview.tolerance")}
                value={String(flow.tolerance)}
                onChange={(v) => flow.setTolerance(Number(v))}
                options={TOLERANCE_CHOICES.map((p) => ({ value: String(p), label: p === 0 ? t("preview.toleranceExact") : `+${p}%` }))}
              />
            </div>
          )}
        </Section>
      )}
      {hasWeightsQuestion && (
        <Section title={t("preview.weights")} description={t("preview.weightsBody")}>
          <SegmentedControl
            label={t("preview.weights")}
            value={flow.weights}
            onChange={flow.setWeights}
            options={[
              { value: "quarantine", label: t("preview.weights.quarantine") },
              { value: "manual", label: t("preview.weights.manual") },
            ]}
          />
        </Section>
      )}
    </div>
  );

  return (
    <>
      <p className={styles["lead"]}>{t("preview.lead")}</p>
      {missingPhotos > 0 && (
        <Callout title={t("preview.photosMissingTitle")}>{fill(t("preview.photosMissing"), { count: number.format(missingPhotos) })}</Callout>
      )}
      <Split aside={aside}>
        <div className={styles["stack"]}>
          <Section title={t("preview.records")} meta={fill(t("preview.recordsTotal"), { count: number.format(total) })}>
            <List label={t("preview.records")}>
              {rows.map((c) => (
                <ListItem key={c} title={labelOf(t, "col", c)} value={number.format(plan.counts[c])} />
              ))}
              {plan.photos.length > 0 && <ListItem title={t("preview.photos")} value={number.format(plan.photos.length)} />}
            </List>
          </Section>

          <Section title={t("preview.parity")}>
            <p className={differing.length === 0 ? styles["lead"] : styles["error"]} role="status">
              {differing.length === 0 ? t("preview.parityOk") : fill(t("preview.parityDiff"), { count: differing.length })}
            </p>
            {differing.length > 0 && (
              <List label={t("preview.parity")}>
                {differing.map((p) => (
                  <ListItem key={p.name} title={labelOf(t, "parity", slug(p.name))} description={fill(t("preview.parityCheck"), { legacy: number.format(p.legacy), imported: number.format(p.imported) })} />
                ))}
              </List>
            )}
            {plan.dayParity.length > 0 && <p className={styles["lead"]}>{fill(t("preview.parityDays"), { count: plan.dayParity.length, entries })}</p>}
            {matching.length > 0 && (
              <Disclosure title={t("preview.parityMatching")} meta={number.format(matching.length)}>
                <List>
                  {matching.map((p) => (
                    <ListItem key={p.name} title={labelOf(t, "parity", slug(p.name))} description={fill(t("preview.parityCheck"), { legacy: number.format(p.legacy), imported: number.format(p.imported) })} />
                  ))}
                </List>
              </Disclosure>
            )}
          </Section>

          {source !== null && <Comparison text={source.text} plan={plan} />}

          <Section title={t("preview.quarantine")} meta={number.format(plan.quarantine.length)} description={t("preview.quarantineBody")}>
            {quarantine.groups.length === 0 ? <p className={styles["lead"]}>{t("preview.quarantineNone")}</p> : groupsList(quarantine.groups, t("preview.quarantine"))}
            {plan.quarantine.length > 0 && (
              <Disclosure title={t("preview.quarantineRows")} meta={number.format(Math.min(plan.quarantine.length, DETAIL_LIMIT))}>
                <ul className={styles["detail"]}>
                  {plan.quarantine.slice(0, DETAIL_LIMIT).map((q) => (
                    <li key={`${q.path}/${q.reason}`}>
                      {q.path}: {q.reason}
                    </li>
                  ))}
                </ul>
              </Disclosure>
            )}
          </Section>

          <NoteGroup title={t("preview.discarded")} body={t("preview.discardedBody")} groups={groupRows(plan.discarded.map((d) => ({ path: d.path, text: d.reason })))} render={groupsList} />
          <NoteGroup title={t("preview.skipped")} body={t("preview.skippedBody")} groups={groupRows(plan.skipped.map((d) => ({ path: d.path, text: d.reason })))} render={groupsList} />
          <NoteGroup title={t("preview.warnings")} body={fill(t("preview.unmapped"), { count: number.format(plan.unmapped.reduce((sum, u) => sum + u.count, 0)) })} groups={groupRows(plan.warnings.map((w) => ({ path: w.path, text: w.message })))} render={groupsList} />
        </div>
      </Split>
      <ActionBar
        sticky
        primary={
          <Link className={buttonClassName("filled")} to="/import/confirm">
            {t("preview.continue")}
          </Link>
        }
        tertiary={
          <Link className={buttonClassName("text")} to="/import">
            {t("choose.again")}
          </Link>
        }
      />
    </>
  );
}

/** A closed section for what is left out: only shown when there is something in it. */
function NoteGroup({
  title,
  body,
  groups,
  render,
}: {
  readonly title: string;
  readonly body: string;
  readonly groups: { readonly total: number; readonly groups: readonly CodeGroup[] };
  readonly render: (groups: readonly CodeGroup[], label: string) => React.ReactNode;
}) {
  if (groups.total === 0) return null;
  return (
    <Disclosure title={title} meta={groups.total}>
      <div className={styles["stack"]}>
        <p className={styles["lead"]}>{body}</p>
        {render(groups.groups, title)}
      </div>
    </Disclosure>
  );
}

function HereFacts({ check, onRetry }: { readonly check: Check; readonly onRetry: () => void }) {
  const t = useCatalog(IMPORT_MESSAGES);
  const { locale } = useLocale();
  if (check.status === "loading") return <Skeleton />;
  if (check.status === "failed") {
    return (
      <ErrorState
        title={t("preview.checkFailed")}
        action={
          <Button variant="tonal" onClick={onRetry}>
            {t("preview.checkRetry")}
          </Button>
        }
      >
        {t("preview.checkFailedBody")}
      </ErrorState>
    );
  }
  const number = numberFormat(locale);
  const s = check.summary;
  const items: readonly (readonly [ImportKey, number])[] = [
    ["preview.created", s.created],
    ["preview.updated", s.updated],
    ["preview.unchanged", s.unchanged],
    ["preview.kept", s.keptSinew],
    ["preview.conflicts", s.conflicts.length],
    ["preview.orphans", s.orphans.length],
  ];
  return <Facts items={items.map(([key, value]) => ({ label: t(key), value: number.format(value) }))} />;
}
