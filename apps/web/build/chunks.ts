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
 * The files of the first visit:
 * - `main`: the shell, all that paints before a screen (React, the router, the navigation);
 * - `data-core`: the domain, the record schemas and zod, as far as four screens or more share them (what three lazy screens share is not worth a first download);
 * - `ui`: the shared components more than two screens use;
 * - `start`: what Today, the local archive and the late parts of the shell (`START`) add to those.
 * Whatever only a later screen uses stays in the chunk of that screen.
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
    { name: "boot", test: /vite\/preload-helper|\/index\.html/, priority: 4 },
    { debugName: "shell", name: (id, graph) => (startup(graph).shell.has(id) ? "main" : null), priority: 3 },
    { name: "data-core", test: /packages\/(domain|data)\/src\/|node_modules\/\.pnpm\/zod/, minShareCount: 4, priority: 2 },
    { name: "ui", test: /packages\/ui\/src\//, minShareCount: 3, priority: 2 },
    // The workspace packages are read through an index that names every module, so being reachable says nothing about being used there.
    { debugName: "start", name: (id, graph) => (startup(graph).start.has(id) && !/packages\/(domain|data|ui)\/src\//.test(id) ? "start" : null), priority: 1 },
  ];
}
