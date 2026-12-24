import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadEnv, type Plugin } from "vite";

/*
  The response headers of the app (public/_headers, the format of Cloudflare Pages). The policy lists every host the page may
  talk to; the only one that changes between builds is the Supabase project, so the file holds a placeholder and the build
  writes that one project there. `*.supabase.co` would let injected code send data to anybody's project.
  `vite preview` answers with the same headers, so the end-to-end tests run under the policy people get.
*/

const PLACEHOLDER = "{supabase}";

/** The file as it is published: the placeholder becomes the origin of the project, or nothing in a local-only build. */
export function renderHeaders(template: string, supabaseUrl: string | undefined): string {
  if (template.split(PLACEHOLDER).length !== 2) throw new Error(`_headers must hold ${PLACEHOLDER} exactly once`);
  const url = supabaseUrl?.trim() ?? "";
  return url === "" ? template.replace(`${PLACEHOLDER} `, "") : template.replace(PLACEHOLDER, new URL(url).origin);
}

/** The headers of a path: every rule that matches it, in order (`/*` matches everything, any other rule one exact path). */
export function headersFor(file: string, path: string): ReadonlyMap<string, string> {
  const found = new Map<string, string>();
  let applies = false;
  for (const line of file.split("\n")) {
    if (line.trim() === "") continue;
    if (!line.startsWith(" ")) {
      applies = line.trim() === "/*" || line.trim() === path;
      continue;
    }
    const colon = line.indexOf(":");
    if (applies) found.set(line.slice(0, colon).trim(), line.slice(colon + 1).trim());
  }
  return found;
}

export function securityHeaders(): Plugin {
  let output = "";
  let supabaseUrl: string | undefined;
  return {
    name: "sinew-security-headers",
    configResolved(config) {
      output = join(config.root, config.build.outDir, "_headers");
      supabaseUrl = loadEnv(config.mode, config.root, "VITE_")["VITE_SUPABASE_URL"];
    },
    writeBundle() {
      // The public folder is already copied: this rewrites the copy, never the source.
      writeFileSync(output, renderHeaders(readFileSync(output, "utf8"), supabaseUrl));
    },
    configurePreviewServer(server) {
      const file = readFileSync(output, "utf8");
      server.middlewares.use((request, response, next) => {
        for (const [name, value] of headersFor(file, (request.url ?? "/").split("?")[0] ?? "/")) response.setHeader(name, value);
        next();
      });
    },
  };
}
