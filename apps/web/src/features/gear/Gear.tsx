import { gearUsage, suggestUses, type GearUsage } from "@sinew/domain";
import { buttonClassName, Chevron, Disclosure, EmptyState, ErrorState, List, ListItem, PageHeader, Skeleton } from "@sinew/ui";
import { Link } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useGearData } from "./data";
import { fill, useGearFormat, type GearFormat } from "./format";
import styles from "./Gear.module.css";
import { GEAR_MESSAGES, type GearKey } from "./messages";

/** `/gear` — shoes, bikes, watches with how much each was used against the limit the person declared. */
export function Gear() {
  const t = useCatalog(GEAR_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/training">{t("gr.back")}</BackLink>} title={t("gr.title")} subtitle={t("gr.lead")} action={<Link className={buttonClassName("filled")} to="/gear/new">{t("gr.new")}</Link>} />
      <WithRuntime>{(runtime) => <Body runtime={runtime} />}</WithRuntime>
    </>
  );
}

function row(u: GearUsage, f: GearFormat) {
  const usage = f.usage(u);
  const count = fill(f.t(u.sessions === 1 ? "gr.sessions.one" : "gr.sessions.other"), { count: String(u.sessions) });
  const facts = [f.t(`gr.kind.${u.gear.kind}` as GearKey), u.sessions === 0 ? f.t("gr.noSessions") : count, ...(u.lastDay === undefined ? [] : [fill(f.t("gr.last"), { day: f.day(u.lastDay) })])];
  return (
    <ListItem
      key={u.gear.id}
      title={<Link to={`/gear/${u.gear.id}`}>{u.gear.name}</Link>}
      description={
        <span className={styles["rowBody"]}>
          <span>{facts.join(" · ")}</span>
          <span>{usage.reached ? `${usage.text} · ${f.t("gr.limitReached")}` : usage.text}</span>
          {usage.ratio !== null && (
            <span className={styles["bar"]} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(usage.ratio * 100))} aria-label={u.gear.name}>
              <span className={styles["fill"]} data-reached={usage.reached || undefined} style={{ "--ratio": String(Math.min(1, usage.ratio)) } as React.CSSProperties} />
            </span>
          )}
        </span>
      }
      action={<Chevron />}
    />
  );
}

function Body({ runtime }: { readonly runtime: AppRuntime }) {
  const f = useGearFormat();
  const data = useGearData(runtime);
  if (data.status === "loading") return <Skeleton height="10rem" />;
  if (data.status === "failed") return <ErrorState title={f.t("gr.failed")} />;
  const usages = data.gear.map((g) => gearUsage(g, data.uses, data.activities));
  const active = usages.filter((u) => u.gear.retiredOn === undefined);
  const retired = usages.filter((u) => u.gear.retiredOn !== undefined);
  const proposals = suggestUses(data.gear, data.uses, data.activities).length;
  if (data.gear.length === 0) {
    return (
      <EmptyState title={f.t("gr.empty")} action={<Link className={buttonClassName("filled")} to="/gear/new">{f.t("gr.new")}</Link>}>
        {f.t("gr.emptyBody")}
      </EmptyState>
    );
  }
  return (
    <div className={styles["stack"]}>
      {active.length > 0 && <List label={f.t("gr.title")}>{active.map((u) => row(u, f))}</List>}
      <List label={f.t("gr.assign")}>
        <ListItem title={<Link to="/gear/assign">{f.t("gr.assign")}</Link>} description={proposals > 0 ? fill(f.t("gr.assignBody"), { count: String(proposals) }) : f.t("gr.assignOpen")} action={<Chevron />} />
      </List>
      {retired.length > 0 && (
        <Disclosure title={`${f.t("gr.retired")} (${String(retired.length)})`}>
          <List label={f.t("gr.retired")}>{retired.map((u) => row(u, f))}</List>
        </Disclosure>
      )}
      {data.unreadable > 0 && <p className={styles["note"]}>{fill(f.t("gr.unreadable"), { count: String(data.unreadable) })}</p>}
    </div>
  );
}
