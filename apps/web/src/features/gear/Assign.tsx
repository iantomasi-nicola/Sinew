import { suggestUses, type Gear } from "@sinew/domain";
import { ActionBar, Button, Chip, EmptyState, ErrorState, List, ListItem, PageHeader, Section, Skeleton } from "@sinew/ui";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { linkUses, unlinkUse } from "./actions";
import { useGearData } from "./data";
import { fill, useGearFormat } from "./format";
import styles from "./Gear.module.css";
import { GEAR_MESSAGES } from "./messages";

const RECENT = 30;

/** `/gear/assign` — proposals to accept with one tap, and the recent sessions with one chip per active gear. Nothing links by itself. */
export function Assign() {
  const t = useCatalog(GEAR_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/gear">{t("as.back")}</BackLink>} title={t("as.title")} subtitle={t("as.lead")} />
      <WithRuntime>{(runtime) => <Body runtime={runtime} />}</WithRuntime>
    </>
  );
}

function Body({ runtime }: { readonly runtime: AppRuntime }) {
  const f = useGearFormat();
  const data = useGearData(runtime);
  const ctx = runtime.data.ctx;
  if (data.status === "loading") return <Skeleton height="12rem" />;
  if (data.status === "failed") return <ErrorState title={f.t("gr.failed")} />;
  const active: readonly Gear[] = data.gear.filter((g) => g.retiredOn === undefined);
  if (active.length === 0) return <EmptyState title={f.t("as.noGear")} />;
  const proposals = suggestUses(data.gear, data.uses, data.activities);
  const linked = new Set(data.uses.map((u) => `${u.activityId}:${u.gearId}`));
  const recent = data.activities.slice(0, RECENT);
  return (
    <div className={styles["stack"]}>
      {proposals.length > 0 && (
        <Section title={f.t("as.proposals")} description={f.t("as.proposalsBody")}>
          <ActionBar primary={<Button onClick={() => void linkUses(ctx, proposals.map((p) => ({ activityId: p.activity.id, gearId: p.gear.id })))}>{fill(f.t("as.acceptAll"), { count: String(proposals.length) })}</Button>} />
        </Section>
      )}
      <Section title={f.t("as.recent")}>
        {recent.length === 0 ? (
          <p className={styles["note"]}>{f.t("as.noActivities")}</p>
        ) : (
          <List label={f.t("as.recent")}>
            {recent.map((a) => (
              <ListItem
                key={a.id}
                title={`${f.day(a.day)} · ${a.sport}${a.distanceMeters === undefined ? "" : ` · ${f.km(a.distanceMeters)} ${f.t("gr.unit.km")}`}`}
                description={
                  <span className={styles["chips"]}>
                    {active.map((g) => {
                      const on = linked.has(`${a.id}:${g.id}`);
                      return (
                        <span key={g.id} role="group" aria-label={fill(f.t("as.chip"), { gear: g.name, day: f.day(a.day) })}>
                          <Chip selected={on} onToggle={(next) => void (next ? linkUses(ctx, [{ activityId: a.id, gearId: g.id }]) : unlinkUse(ctx, a.id, g.id))}>{g.name}</Chip>
                        </span>
                      );
                    })}
                  </span>
                }
              />
            ))}
          </List>
        )}
      </Section>
    </div>
  );
}
