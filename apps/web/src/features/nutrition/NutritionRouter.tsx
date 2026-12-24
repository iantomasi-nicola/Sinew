import { Skeleton } from "@sinew/ui";
import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router";
import { NotFound } from "../../routes/NotFound";

/* `/meals/<screen>`: one lazy entry in the route table (the first download does not grow), then one chunk per screen. */
const Spending = lazy(async () => ({ default: (await import("./spending/Spending")).Spending }));
const Prices = lazy(async () => ({ default: (await import("./prices/Prices")).Prices }));

export function Component() {
  return (
    <Suspense fallback={<Skeleton height="12rem" />}>
      <Routes>
        <Route path="spending" element={<Spending />} />
        <Route path="prices" element={<Prices />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
