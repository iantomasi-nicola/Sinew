import { proposeRecurring } from "@sinew/domain";
import { Button, Section, List, ListItem } from "@sinew/ui";
import { Link } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { nameOfRef } from "./mealplan";
import styles from "./MealPlan.module.css";

/**
 * What the recurring meals propose for the day on screen: each one a row with a one-tap «Aggiungi» and a «Non oggi». Nothing is
 * written until the person taps; the proposal is a pure projection of the rules and the plan (`proposeRecurring`), so it disappears by
 * itself once the meal has anything in it. It shows nothing at all when there is nothing to propose.
 */
export function Proposals({ controls }: { readonly controls: Controls }) {
  const { format, data, place, recurring } = controls;
  const { t } = format;
  if (!recurring.ready) return null;
  const proposals = proposeRecurring(recurring.list, data.plan, place.date, controls.today);
  if (proposals.length === 0) return null;
  return (
    <Section
      title={t("rec.proposed")}
      action={
        proposals.length > 1 ? (
          <Button variant="text" onClick={() => void controls.acceptRecurring(proposals)}>
            {fill(t("rec.addAll"), { count: String(proposals.length) })}
          </Button>
        ) : undefined
      }
    >
      <List label={t("rec.proposed")}>
        {proposals.map((proposal) => (
          <ListItem
            key={proposal.rule.id}
            title={proposal.rule.name}
            description={
              <>
                <span>{format.slot(proposal.rule.slot)}</span>
                <span>{proposal.rule.refs.map((ref) => format.entryName(nameOfRef(ref, data), ref)).join(" · ")}</span>
              </>
            }
            action={
              <>
                <Button variant="text" aria-label={fill(t("rec.skipAria"), { name: proposal.rule.name })} onClick={() => void controls.skipRecurring(proposal)}>
                  {t("rec.skip")}
                </Button>
                <Button variant="tonal" aria-label={fill(t("rec.addAria"), { name: proposal.rule.name })} onClick={() => void controls.acceptRecurring([proposal])}>
                  {t("rec.add")}
                </Button>
              </>
            }
          />
        ))}
      </List>
      <p className={styles["muted"]}>
        <Link to={controls.href({ sheet: "recurring", slot: null, item: null, pick: null })}>{t("rec.manage")}</Link>
      </p>
    </Section>
  );
}
