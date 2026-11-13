import { dosesOn, remaining } from "@sinew/domain";
import { Card, QuietRow } from "@sinew/ui";
import { Link } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { fill } from "../checkin/format";
import { SUPPLEMENT_MESSAGES } from "./messages";
import { useMoment, useSupplements } from "./useSupplements";

export const SUPPLEMENTS_HREF = "/checkin/supplements";

/**
 * The one quiet line that leads to the supplements, in Today and in the Check-in: how many doses of today are still to take, said once
 * (the screen it leads to does not repeat the number). It stays out of the way: nothing while loading or when a collection cannot be read,
 * and in Today nothing at all when no supplement is due (`quiet`); the Check-in keeps a plain link so the screen can always be found.
 */
export function SupplementsRow({ runtime, quiet = false }: { readonly runtime: AppRuntime; readonly quiet?: boolean }) {
  const t = useCatalog(SUPPLEMENT_MESSAGES);
  const state = useSupplements(runtime);
  const now = useMoment(runtime);
  if (state.status !== "ready") return null;
  const { pending, total } = remaining(dosesOn(now.day, state.supplements, state.intakes, state.meals, now));
  if (quiet && total === 0) return null;
  const text =
    state.supplements.length === 0
      ? t("sup.row.none")
      : total === 0
        ? t("sup.title")
        : pending === 0
          ? t("sup.row.done")
          : pending === 1
            ? t("sup.row.pending.one")
            : fill(t("sup.row.pending"), { count: String(pending) });
  return (
    <Card>
      <QuietRow>
        <Link to={SUPPLEMENTS_HREF}>{text}</Link>
      </QuietRow>
    </Card>
  );
}
