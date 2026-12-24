#!/usr/bin/env node
// Checks a production build before it is published (SNW-2109, docs/PRODUCTION.md §2).
//
// The two VITE_SUPABASE_* values enter the bundle at build time, and the committed apps/web/.env points at the DEV project.
// A production build must therefore be a separate build made with the production values; this check proves it:
//   1. the production Supabase host IS in the bundle (the build really got the production values);
//   2. no forbidden host is in it (the dev project host read from apps/web/.env, plus any --forbid-host);
//   3. no administrative key is in it: a JWT whose role is service_role, or a Supabase secret key (sb_secret_...).
// It never prints a key: findings name the file and the kind, with a redacted hint.
//
// Usage: node scripts/check-prod-bundle.mjs --dist apps/web/dist --expect-url https://<ref>.supabase.co [--forbid-host <host>]...
//        [--dev-env apps/web/.env]   (the file whose VITE_SUPABASE_URL host is forbidden; default apps/web/.env, "none" to skip)
// Exit code 0: clean. 1: findings. 2: wrong usage or unreadable build.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";
import { pathToFileURL } from "node:url";

const TEXT_EXTENSIONS = new Set([".js", ".mjs", ".css", ".html", ".json", ".webmanifest", ".map", ".txt", ".svg", ".xml"]);
const JWT = /eyJ[A-Za-z0-9_-]{8,}\.(eyJ[A-Za-z0-9_-]{4,})\.[A-Za-z0-9_-]{8,}/g;
const SECRET_KEY = /sb_secret_[A-Za-z0-9_-]{8,}/g;

/** The host of an address, lowercase, or `null` when it is not an absolute address. */
export function hostOf(address) {
  try {
    return new URL(address).hostname.toLowerCase();
  } catch {
    return null;
  }
}

/** The value of a variable in the text of a `.env` file (quotes and inline comments are not used by Sinew's file), or `null`. */
export function envValue(text, name) {
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (match !== null && match[1] === name) return match[2].replace(/^["']|["']$/g, "") || null;
  }
  return null;
}

function* walk(dir) {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* walk(path);
    else yield path;
  }
}

/** The role claim of a JWT payload, or `null` when the text is not a JWT with a readable payload. */
function roleOf(payloadPart) {
  try {
    const claims = JSON.parse(Buffer.from(payloadPart, "base64url").toString("utf8"));
    return typeof claims === "object" && claims !== null && typeof claims.role === "string" ? claims.role : null;
  } catch {
    return null;
  }
}

/**
 * Scans the files of a build. Returns `{ files, findings }`; each finding is `{ kind, file, detail }`, never a secret value.
 * kinds: missing-dist, missing-expected-host, forbidden-host, service-role-jwt, secret-key, env-file.
 */
export function scanDist({ dist, expectUrl, forbidHosts = [] }) {
  const findings = [];
  if (!existsSync(join(dist, "index.html"))) return { files: 0, findings: [{ kind: "missing-dist", file: dist, detail: "index.html not found: is this a build?" }] };
  const expectHost = hostOf(expectUrl);
  if (expectHost === null) return { files: 0, findings: [{ kind: "missing-expected-host", file: "-", detail: "the expected Supabase URL is not an absolute address" }] };
  const forbidden = [...new Set(forbidHosts.map((h) => h.toLowerCase()).filter((h) => h !== "" && h !== expectHost))];
  let files = 0;
  let expectedSeen = false;
  for (const path of walk(dist)) {
    const name = relative(dist, path);
    if (/(^|\/)\.env(\.|$)/.test(name)) findings.push({ kind: "env-file", file: name, detail: "an environment file is part of the build" });
    if (!TEXT_EXTENSIONS.has(extname(path)) && !basename(path).startsWith("_")) continue; // _headers, _redirects: Cloudflare Pages files, they carry the policy
    files += 1;
    const text = readFileSync(path, "utf8");
    const lower = text.toLowerCase();
    if (lower.includes(expectHost)) expectedSeen = true;
    for (const host of forbidden) {
      if (lower.includes(host)) findings.push({ kind: "forbidden-host", file: name, detail: `contains the host ${host}` });
    }
    for (const match of text.matchAll(JWT)) {
      const role = roleOf(match[1] ?? "");
      if (role === "service_role") findings.push({ kind: "service-role-jwt", file: name, detail: `a service_role key (${match[0].slice(0, 6)}…redacted)` });
    }
    for (const match of text.matchAll(SECRET_KEY)) findings.push({ kind: "secret-key", file: name, detail: `a Supabase secret key (${match[0].slice(0, 10)}…redacted)` });
  }
  if (!expectedSeen) findings.push({ kind: "missing-expected-host", file: "-", detail: `the production host ${expectHost} is not in the build: it was made with other values` });
  return { files, findings };
}

function parseArgs(argv) {
  const args = { dist: "apps/web/dist", expectUrl: process.env.EXPECT_SUPABASE_URL ?? "", forbidHosts: [], devEnv: "apps/web/.env" };
  for (let i = 0; i < argv.length; i += 1) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined) throw new Error(`${flag} needs a value`);
    if (flag === "--dist") args.dist = value;
    else if (flag === "--expect-url") args.expectUrl = value;
    else if (flag === "--forbid-host") args.forbidHosts.push(value);
    else if (flag === "--dev-env") args.devEnv = value;
    else throw new Error(`unknown option ${flag}`);
    i += 1;
  }
  if (args.expectUrl === "") throw new Error("--expect-url (or EXPECT_SUPABASE_URL) is required");
  return args;
}

function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`check-prod-bundle: ${error.message}`);
    process.exit(2);
  }
  const forbidHosts = [...args.forbidHosts];
  if (args.devEnv !== "none") {
    if (!existsSync(args.devEnv)) {
      console.error(`check-prod-bundle: ${args.devEnv} not found (the dev host to forbid is read from it; pass --dev-env none to skip)`);
      process.exit(2);
    }
    const devHost = hostOf(envValue(readFileSync(args.devEnv, "utf8"), "VITE_SUPABASE_URL") ?? "");
    if (devHost !== null) forbidHosts.push(devHost);
  }
  const { files, findings } = scanDist({ dist: args.dist, expectUrl: args.expectUrl, forbidHosts });
  if (findings.some((f) => f.kind === "missing-dist")) {
    console.error(`check-prod-bundle: ${findings[0].detail} (${args.dist})`);
    process.exit(2);
  }
  if (findings.length > 0) {
    console.error(`check-prod-bundle: FAILED (${findings.length} finding(s) in ${files} files)`);
    for (const f of findings) console.error(`  [${f.kind}] ${f.file}: ${f.detail}`);
    process.exit(1);
  }
  console.log(`check-prod-bundle: ok (${files} files; production host present, ${forbidHosts.length} forbidden host(s) absent, no administrative key)`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main();
