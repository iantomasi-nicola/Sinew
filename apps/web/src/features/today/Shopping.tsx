import { buttonClassName, Card, EmptyState, ErrorState, Metric, ProvenanceBadge, Section, Skeleton } from "@sinew/ui";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { DEFAULT_DAYS } from "../pantry/kitchen";
import { fill, useFormat } from "../pantry/format";
import { Problems } from "../pantry/Problems";
import { useKitchen } from "../pantry/useKitchen";
import { TODAY_MESSAGES } from "./messages";
import styles from "./Today.module.css";
import { shoppingProblems, shoppingSummary } from "./today";

const LIST_HREF = "/shopping";

/** How many things to buy for the next days and what they cost, from the same kitchen the shopping list is built from. */
export function Shopping({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(TODAY_MESSAGES);
  const format = useFormat();
  const state = useKitchen(runtime, DEFAULT_DAYS);

  if (state.status === "loading") {
    return (
      <Section title={t("td.shopping")}>
        <Skeleton height="6.625rem" />
      </Section>
    );
  }
  if (state.status === "failed") {
    return (
      <Section title={t("td.shopping")}>
        <ErrorState retry title={t("td.failed")}>{fill(t("td.failedBody"), { message: state.message })}</ErrorState>
      </Section>
    );
  }

  const { kitchen } = state;
  const summary = shoppingSummary(kitchen);
  const days = String(DEFAULT_DAYS);
  const total = summary.total;
  return (
    <Section title={t("td.shopping")} action={<Link className={buttonClassName("text")} to={LIST_HREF}>{t("td.list")}</Link>}>
      {!summary.hasList ? (
        <EmptyState title={t("td.noShopping")}>{t("td.noShoppingBody")}</EmptyState>
      ) : (
        <Card level="plain">
          <div className={styles["tiles"]} role="group" aria-label={t("td.shopping")}>
            <Metric
              label={t("td.toBuy")}
              value={format.number(summary.items)}
              unit={t(summary.items === 1 ? "td.item" : "td.items")}
              note={summary.items === 0 ? fill(t("td.allCovered"), { days }) : fill(t("td.nextDays"), { days })}
            />
            <Metric
              label={t("td.total")}
              value={total === null ? null : format.money(total.money)}
              missing="?"
              note={
                total === null ? undefined : (
                  <>
                    <ProvenanceBadge provenance={total.estimated ? "estimated" : "measured"} label={total.estimated ? t("td.estimated") : t("td.priceMeasured")} />
                    {total.missing > 0 && <span>{fill(t("td.totalPartial"), { count: String(total.missing) })}</span>}
                  </>
                )
              }
            />
          </div>
        </Card>
      )}
      <Problems problems={shoppingProblems(kitchen.problems)} foods={kitchen.foods} />
    </Section>
  );
}
