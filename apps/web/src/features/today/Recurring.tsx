import { itemsFromProposal, proposeRecurring, type IsoDate, type MealLogEntry, type PlanItem, type RecurringProposal } from "@sinew/domain";
import { Button, List, ListItem, Section, Snackbar } from "@sinew/ui";
import { useState } from "react";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { commit, markEaten, unmarkEaten } from "../mealplan/actions";
import { useMealFormat } from "../mealplan/format";
import { nameOfRef, type Data } from "../mealplan/mealplan";
import { useRecurring } from "../mealplan/useRecurring";
import { fill } from "../pantry/format";
import { QUICK_MESSAGES } from "./quick-messages";
import { MEALPLAN_CORE } from "../mealplan/messages-core";

interface Eaten {
  readonly name: string;
  readonly items: readonly PlanItem[];
  readonly entries: readonly MealLogEntry[];
}
interface Notice {
  readonly text: string;
  readonly error?: boolean;
  readonly undo?: Eaten;
}

/**
 * The recurring meals due today whose meal is still empty in the plan, each eaten in ONE tap: it enters the plan and is marked, as if the
 * person had accepted it on the plan and ticked it there. «Annulla» takes both back. Skipping and managing them stays on the plan.
 * It is a chunk of its own, downloaded only when the person has recurring meals.
 */
export function Recurring({ runtime, today, data }: { readonly runtime: AppRuntime; readonly today: IsoDate; readonly data: Data }) {
  const format = useMealFormat(MEALPLAN_CORE);
  const { t } = format;
  const q = useCatalog(QUICK_MESSAGES);
  const recurring = useRecurring(runtime);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [busy, setBusy] = useState(false);
  const ctx = runtime.data.ctx;
  const proposals = recurring.ready ? proposeRecurring(recurring.list, data.plan, today, today) : [];

  const failed = (reason: string): void => setNotice({ text: fill(t("mp.failed"), { reason }), error: true });

  const eat = async (proposal: RecurringProposal): Promise<void> => {
    const items = itemsFromProposal(proposal, proposal.rule.refs.map(() => ctx.newId()));
    if (!items.ok) return failed(items.error);
    setBusy(true);
    const planned = await commit(ctx, { put: items.value, remove: [] });
    const entries: MealLogEntry[] = [];
    let problem = planned.ok ? null : planned.error;
    for (const item of planned.ok ? items.value : []) {
      const marked = await markEaten(ctx, item, data.recipes);
      if (marked.ok) entries.push(marked.value);
      else problem = marked.error;
    }
    setBusy(false);
    if (problem !== null) return failed(problem);
    setNotice({ text: fill(t("eat.done"), { name: proposal.rule.name }), undo: { name: proposal.rule.name, items: items.value, entries } });
  };

  const undo = async (eaten: Eaten): Promise<void> => {
    const unmarked = await unmarkEaten(ctx, eaten.entries, data.recipes, today);
    const removed = unmarked.ok ? await commit(ctx, { put: [], remove: eaten.items.map((item) => item.id) }) : unmarked;
    if (!removed.ok) return failed(removed.error);
    setNotice({ text: fill(t("eat.undone"), { name: eaten.name }) });
  };

  const undoable = notice?.undo;
  return (
    <>
      {proposals.length > 0 && (
        <Section title={t("rec.proposed")}>
          <List plain label={t("rec.proposed")}>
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
                  <Button variant="tonal" busy={busy} aria-label={fill(q("quick.eatAria"), { name: proposal.rule.name })} onClick={() => void eat(proposal)}>
                    {t("eat.mark")}
                  </Button>
                }
              />
            ))}
          </List>
        </Section>
      )}
      {notice !== null && (
        <Snackbar
          {...(notice.error ? { error: true } : {})}
          action={
            undoable === undefined ? undefined : (
              <Button variant="text" onClick={() => void undo(undoable)}>
                {t("mp.undo")}
              </Button>
            )
          }
        >
          {notice.text}
        </Snackbar>
      )}
    </>
  );
}
