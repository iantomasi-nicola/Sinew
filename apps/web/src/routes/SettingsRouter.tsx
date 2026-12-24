import { Skeleton } from "@sinew/ui";
import { lazy, Suspense } from "react";
import { Route, Routes } from "react-router";
import { NotFound } from "./NotFound";

/* The screens under `/settings/`: one lazy entry in the route table (the first download stays small), then one chunk per screen. */
const Quarantine = lazy(async () => ({ default: (await import("../features/import/QuarantineScreen")).QuarantineScreen }));
const Gestures = lazy(async () => ({ default: (await import("../features/gestures/Gestures")).Gestures }));
const Restore = lazy(async () => ({ default: (await import("./Restore")).Restore }));

export function Component() {
  return (
    <Suspense fallback={<Skeleton height="12rem" />}>
      <Routes>
        <Route path="import/quarantine" element={<Quarantine />} />
        <Route path="gestures" element={<Gestures />} />
        <Route path="restore" element={<Restore />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
