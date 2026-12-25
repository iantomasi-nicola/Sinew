import { activityFromData, gearFromData, gearUseFromData } from "@sinew/data";
import type { Activity, Gear, GearUse } from "@sinew/domain";
import { useMemo } from "react";
import { useCollection } from "../../data/useCollection";
import type { AppRuntime } from "../../data/types";
import { readRows } from "../pantry/read";

export const GEAR = "gear_items";
export const GEAR_USES = "gear_uses";

export type GearData =
  | { readonly status: "loading" }
  | { readonly status: "failed" }
  | { readonly status: "ready"; readonly gear: readonly Gear[]; readonly uses: readonly GearUse[]; readonly activities: readonly Activity[]; readonly unreadable: number };

/** The gear, its links and the sessions, live. Rows the bridges refuse are counted, never hidden. */
export function useGearData(runtime: AppRuntime): GearData {
  const g = useCollection(runtime, GEAR);
  const u = useCollection(runtime, GEAR_USES);
  const a = useCollection(runtime, "activities");
  return useMemo<GearData>(() => {
    if (g.status === "failed" || u.status === "failed" || a.status === "failed") return { status: "failed" };
    if (g.status !== "ready" || u.status !== "ready" || a.status !== "ready") return { status: "loading" };
    const gear = readRows(GEAR, g.records, gearFromData);
    const uses = readRows(GEAR_USES, u.records, gearUseFromData);
    const activities = readRows("activities", a.records, activityFromData);
    return {
      status: "ready",
      gear: [...gear.items].sort((x, y) => x.name.localeCompare(y.name)),
      uses: uses.items,
      activities: [...activities.items].sort((x, y) => (`${x.day}${String(x.startMinute ?? 0).padStart(4, "0")}` < `${y.day}${String(y.startMinute ?? 0).padStart(4, "0")}` ? 1 : -1)),
      unreadable: gear.unreadable.length + uses.unreadable.length,
    };
  }, [g, u, a]);
}
