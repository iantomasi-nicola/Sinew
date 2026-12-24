import { Skeleton } from "@sinew/ui";
import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router";
import { NotFound } from "../../routes/NotFound";

/* `/meals/<screen>`: one lazy entry in the route table (the first download does not grow), then one chunk per screen. */
const Spending = lazy(async () => ({ default: (await import("./spending/Spending")).Spending }));
const Prices = lazy(async () => ({ default: (await import("./prices/Prices")).Prices }));
const Micros = lazy(async () => ({ default: (await import("./micros/Micros")).Micros }));
const MicroFood = lazy(async () => ({ default: (await import("./micros/MicroFood")).MicroFood }));
const Fueling = lazy(async () => ({ default: (await import("./fueling/Fueling")).Fueling }));
const Evidence = lazy(async () => ({ default: (await import("./evidence/Evidence")).Evidence }));
const Reminders = lazy(async () => ({ default: (await import("./reminders/Reminders")).Reminders }));
const Optimizer = lazy(async () => ({ default: (await import("./optimizer/Optimizer")).Optimizer }));

export function Component() {
  return (
    <Suspense fallback={<Skeleton height="12rem" />}>
      <Routes>
        <Route path="spending" element={<Spending />} />
        <Route path="prices" element={<Prices />} />
        <Route path="micros" element={<Micros />} />
        <Route path="micros/:foodId" element={<MicroFood />} />
        <Route path="fueling" element={<Fueling />} />
        <Route path="supplements" element={<Evidence />} />
        <Route path="reminders" element={<Reminders />} />
        <Route path="optimize" element={<Optimizer />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
