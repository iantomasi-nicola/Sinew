import { join } from "node:path";
import type { Rolldown } from "vite";

type Graph = Pick<Rolldown.ChunkingContext, "getModuleInfo">;

/** The modules `roots` load without waiting: themselves and everything they import statically, except what `skip` already holds. */
function staticClosure(graph: Graph, roots: readonly string[], skip: ReadonlySet<string> = new Set()): ReadonlySet<string> {
  const found = new Set<string>();
  const pending = [...roots];
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (found.has(id) || skip.has(id)) continue;
    const info = graph.getModuleInfo(id);
    if (info === null) throw new Error(`chunks: ${id} is not in the build`);
    found.add(id);
    pending.push(...info.importedIds);
  }
  return found;
}

/**
 * What the first visit opens: the Today screen, the local archive, and the parts of the shell that arrive right after its first paint.
 * Not the update button: its module starts the service worker (which downloads the whole app for offline use) as soon as it is evaluated,
 * so it is a chunk of its own, loaded when the first screen has had its time (`AFTER_FIRST_SCREEN_MS`).
 */
export const START = ["routes/Today.tsx", "data/runtime.ts", "shell/SyncIndicator.tsx", "shell/StorageNotice.tsx"];

/**
 * Shared components the first visit does not draw: charts, the forms of the sheets, the review of a proposal. They are a chunk of their own
 * (`ui-more`), loaded with the first screen that needs one. A list and not a deduction, because every screen reads the components through one index.
 * If Today takes one of these the whole chunk joins the first visit: `src/startup.test.ts` says so, take it off the list then.
 */
export const LATER_UI = /packages\/ui\/src\/components\/(charts\/|(ProposalReview|QuantityField|DayStrip|DateField|DatePicker|TimeField|ListBar|WindowedList|NutriScoreBadge|GapList)\.)/;

/**
 * The files of the first visit:
 * - `main`: the shell, all that paints before a screen (React, the router, the navigation);
 * - `data-core`: the domain, data and zod modules the first visit itself reads (the record schemas are not among them: `createLazySchemas`); `data-more` holds the ones four screens or more share;
 * - `ui`: the shared components more than two screens use, except those of `LATER_UI`, which are in `ui-more`;
 * - `start`: what Today, the local archive and the late parts of the shell (`START`) add to those.
 * Whatever only a later screen uses stays in the chunk of that screen, but for the ones of intervals.icu (below).
 */
export function startupChunks(root: string): Rolldown.CodeSplittingGroup[] {
  const source = (path: string): string => join(root, "src", path);
  let sets: { readonly shell: ReadonlySet<string>; readonly start: ReadonlySet<string> } | null = null;
  const startup = (graph: Graph) => {
    if (sets === null) {
      const shell = staticClosure(graph, [source("main.tsx")]);
      sets = { shell, start: staticClosure(graph, START.map(source), shell) };
    }
    return sets;
  };
  return [
    // Vite's helper for `import()` is all the boot script in index.html needs: inside `main` it would pull the whole shell before the first paint.
    { name: "boot", test: /vite\/preload-helper|\/index\.html/, priority: 5 },
    { debugName: "shell", name: (id, graph) => (startup(graph).shell.has(id) ? "main" : null), priority: 4 },
    // Not the index of the package: a chunk also takes what its modules import, and the index imports every component.
    { name: "ui", test: (id) => /packages\/ui\/src\/(?!index\.)/.test(id) && !LATER_UI.test(id), minShareCount: 3, priority: 3 },
    // Without what they import: the days and quantities of the domain that a date field reads are the first visit's own.
    { name: "ui-more", test: LATER_UI, minShareCount: 3, priority: 2.5, includeDependenciesRecursively: false },
    // The workspace packages are read through an index that names every module, so being reachable says nothing about being used there.
    { debugName: "start", name: (id, graph) => (startup(graph).start.has(id) && !/packages\/(domain|data|ui)\/src\//.test(id) ? "start" : null), priority: 2 },
    // Conflicts, removed sessions and what the other screens show of them, in one file, and the reading screens of intervals.icu in another: the shell
    // lists every chunk by name for the preload, so ten small ones would cost the first visit more than their code costs a later screen.
    { name: "icu-sessions", test: /features\/icu\/(?:Conflicts|Removed|removals|session-(?:actions|messages)|sessionText|useNotice|useSessions|SessionDoors|SessionOrigin|Sessions\.module)\./, priority: 1 },
    { name: "icu-screens", test: /features\/icu\/(?:Icu|Issues|Planned|Wellness|Activities|WithIcuData|SimilarSessions|ActivityDetail|Send|Connected|connected-messages|RouteMap|StreamChart|streams|pace)\./, priority: 0 },
  ];
}
