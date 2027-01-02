import { addDays, dosesOn, groupByClock, isPending, missedOn, remaining, stockState, type Dose, type DoseGroup, type Supplement } from "@sinew/domain";
import { Badge, Button, buttonClassName, List, ListItem, QuietRow, Section, Snackbar } from "@sinew/ui";
import { useState } from "react";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { fill } from "../pantry/format";
import { SUPPLEMENTS_HREF } from "../supplements/Row";
import { takeDoses, untakeDoses, type Target } from "../supplements/actions";
import { useMoment, useSupplements } from "../supplements/useSupplements";
import { REMINDER_MESSAGES } from "./reminders-messages";
import { useReserved } from "./reserved";
import styles from "./Today.module.css";

/** At most this many names in a line: «A, B, C e altri 2». */
const NAMES_SHOWN = 3;
/** More groups than this are the screen's business, not a card's. */
const GROUPS_SHOWN = 4;

interface Notice {
  readonly text: string;
  readonly error?: boolean;
  readonly undo?: () => Promise<void>;
}

const targetOf = (d: Dose): Target => ({ supplementId: d.supplement.id, slot: d.slot });
const unique = (names: readonly string[]): readonly string[] => [...new Set(names)];

/**
 * «Reminders» of Today (SNW-138): what the day asks right now, by the hour — the supplements still to take (one tap per time), the ones running
 * low, and, in one quiet line, what was not taken yesterday (SNW-1172). It says nothing when there is nothing to say, and never repeats a
 * number the screen of the supplements already shows. Check-ups and the meal before a session are not here yet (backlog).
 */
export function Reminders({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(REMINDER_MESSAGES);
  const state = useSupplements(runtime);
  const now = useMoment(runtime);
  const reserved = useReserved("reminders");
  const [notice, setNotice] = useState<Notice | null>(null);
  if (state.status !== "ready" || state.supplements.length === 0) return null;
  const ctx = runtime.data.ctx;
  const doses = dosesOn(now.day, state.supplements, state.intakes, state.meals, now);
  const groups = groupByClock(doses.filter(isPending));
  const missed = unique(missedOn(addDays(now.day, -1), state.supplements, state.intakes, state.meals, now).map((d) => d.supplement.name));
  const low = state.supplements.filter((s) => s.active && ["low", "empty"].includes(stockState(s).kind));
  const allDone = doses.length > 0 && remaining(doses).pending === 0;
  if (groups.length === 0 && low.length === 0 && missed.length === 0 && !allDone) return null;

  const namesOf = (names: readonly string[]): string => (names.length > NAMES_SHOWN ? fill(t("rm.yesterdayMore"), { names: names.slice(0, NAMES_SHOWN).join(", "), count: String(names.length - NAMES_SHOWN) }) : names.join(", "));
  const lowText = (s: Supplement): string => {
    const stock = stockState(s);
    if (stock.kind === "empty") return t("rm.empty");
    if (stock.kind !== "low") return "";
    return stock.days === 0 ? t("rm.low.zero") : stock.days === 1 ? t("rm.low.one") : fill(t("rm.low"), { days: String(stock.days) });
  };

  const take = async (group: DoseGroup): Promise<void> => {
    const targets = group.doses.filter((d) => d.intake === null).map(targetOf);
    const names = unique(group.doses.map((d) => d.supplement.name)).join(", ");
    const done = await takeDoses(ctx, targets, now.day, now);
    if (!done.ok) return setNotice({ text: t("rm.failed"), error: true });
    setNotice({
      text: fill(t("rm.noted"), { names }),
      undo: async () => {
        const back = await untakeDoses(ctx, targets, now.day);
        setNotice(back.ok ? { text: t("rm.undone") } : { text: t("rm.failed"), error: true });
      },
    });
  };

  const undoable = notice?.undo;
  return (
    <div ref={reserved.ref} className={styles["room"]} style={reserved.room}>
      <Section
        title={t("rm.title")}
        action={
          <Link className={buttonClassName("text")} to={SUPPLEMENTS_HREF}>
            {t("rm.open")}
          </Link>
        }
      >
        {groups.length > 0 && (
          <List plain label={t("rm.title")}>
            {groups.slice(0, GROUPS_SHOWN).map((group) => {
              const names = unique(group.doses.map((d) => d.supplement.name));
              const late = group.doses.some((d) => d.status === "overdue");
              return (
                <ListItem
                  key={group.clock}
                  title={group.clock}
                  description={
                    <>
                      <span>{names.join(", ")}</span>
                      {late && (
                        <span>
                          <Badge tone="accent">{t("rm.overdue")}</Badge>
                        </span>
                      )}
                    </>
                  }
                  action={
                    <Button variant="tonal" aria-label={fill(t("rm.takeAria"), { names: names.join(", "), clock: group.clock })} onClick={() => void take(group)}>
                      {t("rm.take")}
                    </Button>
                  }
                />
              );
            })}
          </List>
        )}
        {low.length > 0 && (
          <List plain label={t("rm.stock")}>
            {low.map((s) => (
              <ListItem key={s.id} title={<Link to={`${SUPPLEMENTS_HREF}?sheet=${s.id}`}>{s.name}</Link>} description={lowText(s)} />
            ))}
          </List>
        )}
        {groups.length === 0 && allDone && (
          <QuietRow>
            <Link to={SUPPLEMENTS_HREF}>{t("rm.allDone")}</Link>
          </QuietRow>
        )}
        {missed.length > 0 && (
          <QuietRow>
            <Link to={SUPPLEMENTS_HREF}>{fill(t("rm.yesterday"), { names: namesOf(missed) })}</Link>
          </QuietRow>
        )}
      </Section>
      {notice !== null && (
        <Snackbar
          {...(notice.error === true ? { error: true } : {})}
          action={
            undoable === undefined ? undefined : (
              <Button variant="text" onClick={() => void undoable()}>
                {t("rm.undo")}
              </Button>
            )
          }
        >
          {notice.text}
        </Snackbar>
      )}
    </div>
  );
}
