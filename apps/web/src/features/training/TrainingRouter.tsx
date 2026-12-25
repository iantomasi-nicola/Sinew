import { lazy, Suspense } from "react";
import { Navigate, useLocation } from "react-router";
import { Skeleton } from "@sinew/ui";
import { Editor } from "./Editor";
import { Exercises } from "./Exercises";
import { Log } from "./Log";
import { LogDetail } from "./LogDetail";
import { Records } from "./Records";
import { Training } from "./Training";

/** The share page draws a canvas: its code is a chunk of its own, downloaded only when it is opened. */
const Share = lazy(async () => ({ default: (await import("./Share")).Share }));

/*
  The application's route table holds one entry (`/training/*`) that loads this component, so the first download carries one short line
  instead of one per screen. Each screen still has its own URL; this only reads the path.
*/

/** A path that is not one of the screens goes back to the week. */
function Back() {
  return <Navigate to="/training" replace />;
}

/** `/training`, `/training/new`, `/training/:id`, `/training/log`, `/training/log/session/:id`, `/training/log/session/:id/share`, `/training/log/activity/:id`, `/training/records`, `/training/exercises`, `/training/exercises/:key`. */
export function TrainingRouter() {
  const [first, second, third, fourth, ...more] = useLocation().pathname.split("/").filter((segment) => segment !== "").slice(1);
  if (more.length > 0) return <Back />;
  if (first === undefined) return <Training />;
  if (first === "exercises") return third === undefined ? <Exercises exerciseKey={second === undefined ? null : decodeURIComponent(second)} /> : <Back />;
  if (first === "records") return second === undefined ? <Records /> : <Back />;
  if (first === "log") {
    if (second === undefined) return <Log />;
    if ((second === "session" || second === "activity") && third !== undefined) {
      if (fourth === undefined) return <LogDetail kind={second} id={third} />;
      if (fourth === "share") {
        return (
          <Suspense fallback={<Skeleton />}>
            <Share kind={second} id={third} />
          </Suspense>
        );
      }
    }
    return <Back />;
  }
  if (second !== undefined) return <Back />;
  return <Editor id={first === "new" ? null : first} />;
}
