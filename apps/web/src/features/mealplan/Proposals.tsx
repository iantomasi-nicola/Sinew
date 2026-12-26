import { proposeRecurring, type IsoDate } from "@sinew/domain";
import { Button, List, ListItem, QuietRow, Section } from "@sinew/ui";
import { Link } from "react-router";
import { fill } from "../pantry/format";
import type { Controls } from "./controls";
import { nameOfRef } from "./mealplan";

/**
 * What the recurring meals propose for the days on screen (one day, or the seven of the week): each one a row with a one-tap «Aggiungi» and a «Non oggi». Nothing is
 * written until the person taps; the proposal is a pure projection of the rules and the plan (`proposeRecurring`), so it disappears by
 * itself once the meal has anything in it. It shows nothing at all when there is nothing to propose.
 */
export function Proposals({ controls, days }: { readonly controls: Controls; readonly days: readonly IsoDate[] }) {
  const { format, data, recurring } = controls;
  const { t } = format;
  if (!recurring.ready) return null;
  const proposals = days.flatMap((day) => proposeRecurring(recurring.list, data.plan, day, controls.today));
  const several = days.length > 1;
  if (proposals.length === 0) return null;
  return (
    <Section
      title={t(several ? "rec.proposedWeek" : "rec.proposed")}
      action={
        proposals.length > 1 ? (
          <Button variant="text" onClick={() => void controls.acceptRecurring(proposals)}>
            {fill(t("rec.addAll"), { count: String(proposals.length) })}
          </Button>
        ) : undefined
      }
    >
      <List label={t(several ? "rec.proposedWeek" : "rec.proposed")}>
        {proposals.map((proposal) => {
          const label = several ? `${proposal.rule.name} · ${format.dayLabel(proposal.day)}` : proposal.rule.name;
          return (
          <ListItem
            key={`${proposal.rule.id}:${proposal.day}`}
            title={proposal.rule.name}
            description={
              <>
                <span>{several ? format.meal({ day: proposal.day, slot: proposal.rule.slot }, true) : format.slot(proposal.rule.slot)}</span>
                <span>{proposal.rule.refs.map((ref) => format.entryName(nameOfRef(ref, data), ref)).join(" · ")}</span>
              </>
            }
            action={
              <>
                <Button variant="text" aria-label={fill(t(several ? "rec.skipDayAria" : "rec.skipAria"), { name: label })} onClick={() => void controls.skipRecurring(proposal)}>
                  {t(several ? "rec.skipDay" : "rec.skip")}
                </Button>
                <Button variant="tonal" aria-label={fill(t("rec.addAria"), { name: label })} onClick={() => void controls.acceptRecurring([proposal])}>
                  {t("rec.add")}
                </Button>
              </>
            }
          />
          );
        })}
      </List>
      <QuietRow>
        <Link to={controls.href({ sheet: "recurring", slot: null, item: null, pick: null })}>{t("rec.manage")}</Link>
      </QuietRow>
    </Section>
  );
}
