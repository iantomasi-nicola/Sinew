import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { envValue, hostOf, scanDist } from "../../../scripts/check-prod-bundle.mjs";

const SCRIPT = resolve(process.cwd(), "..", "..", "scripts", "check-prod-bundle.mjs");
const PROD = "https://prodprojectref.supabase.co";
const DEV = "devprojectref.supabase.co";
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
/** An invented JWT: header.payload.signature with the given role (not a real key of anything). */
const jwt = (role) => `${b64({ alg: "HS256", typ: "JWT" })}.${b64({ iss: "supabase", role })}.${"x".repeat(20)}`;

const made = [];
function build(files) {
  const dir = mkdtempSync(join(tmpdir(), "sinew-dist-"));
  made.push(dir);
  mkdirSync(join(dir, "assets"));
  writeFileSync(join(dir, "index.html"), "<html></html>");
  for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
  return dir;
}
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const kinds = (result) => result.findings.map((f) => f.kind);

describe("scanDist", () => {
  it("passes a build made with the production values and no administrative key, even with the word service_role in a library", () => {
    const dist = build({ "assets/main.js": `const u="${PROD}";const k="sb_publishable_abc123def456";/* the library mentions service_role in a comment */const r="service_role";` });
    const result = scanDist({ dist, expectUrl: PROD, forbidHosts: [DEV] });
    expect(result.findings).toEqual([]);
    expect(result.files).toBe(2);
  });

  it("fails a build that still carries the dev host (the committed .env was used)", () => {
    const dist = build({ "assets/main.js": `a("${PROD}");b("https://${DEV}")` });
    const result = scanDist({ dist, expectUrl: PROD, forbidHosts: [DEV] });
    expect(kinds(result)).toEqual(["forbidden-host"]);
    expect(result.findings[0].file).toBe("assets/main.js");
  });

  it("fails a build made only with the dev values: the production host is missing, the dev host is there", () => {
    const dist = build({ "assets/main.js": `a("https://${DEV}")` });
    expect(kinds(scanDist({ dist, expectUrl: PROD, forbidHosts: [DEV] })).sort()).toEqual(["forbidden-host", "missing-expected-host"]);
  });

  it("reads the Cloudflare _headers file too: the policy of a dev build names the dev host", () => {
    const dist = build({ "assets/main.js": `"${PROD}"`, _headers: `connect-src 'self' https://${DEV}` });
    expect(kinds(scanDist({ dist, expectUrl: PROD, forbidHosts: [DEV] }))).toEqual(["forbidden-host"]);
  });

  it("fails a local-only build (no Supabase values at all)", () => {
    const dist = build({ "assets/main.js": "console.log(1)" });
    expect(kinds(scanDist({ dist, expectUrl: PROD, forbidHosts: [DEV] }))).toEqual(["missing-expected-host"]);
  });

  it("finds a service_role JWT anywhere in the build (js, html, map, manifest) and never prints it", () => {
    const secret = jwt("service_role");
    for (const file of ["assets/a.js", "index2.html", "assets/a.js.map", "m.webmanifest"]) {
      const dist = build({ "assets/main.js": `"${PROD}"`, [file]: `x="${secret}"` });
      const result = scanDist({ dist, expectUrl: PROD, forbidHosts: [DEV] });
      expect(kinds(result), file).toEqual(["service-role-jwt"]);
      expect(JSON.stringify(result.findings)).not.toContain(secret);
      expect(JSON.stringify(result.findings)).not.toContain(secret.split(".")[1]);
    }
  });

  it("does not flag the anon or authenticated JWT (public by design), nor text that only looks like a JWT", () => {
    const dist = build({ "assets/main.js": `"${PROD}";"${jwt("anon")}";"${jwt("authenticated")}";"eyJhbGciOiJIUzI1NiJ9.notbase64json!.signaturesignature"` });
    expect(scanDist({ dist, expectUrl: PROD, forbidHosts: [DEV] }).findings).toEqual([]);
  });

  it("finds a Supabase secret key and redacts it", () => {
    const dist = build({ "assets/main.js": `"${PROD}";"sb_secret_AbCdEfGh1234567890"` });
    const result = scanDist({ dist, expectUrl: PROD, forbidHosts: [] });
    expect(kinds(result)).toEqual(["secret-key"]);
    expect(JSON.stringify(result.findings)).not.toContain("AbCdEfGh1234567890");
  });

  it("finds an environment file left in the build", () => {
    const dist = build({ "assets/main.js": `"${PROD}"`, ".env": "VITE_SUPABASE_URL=x" });
    expect(kinds(scanDist({ dist, expectUrl: PROD, forbidHosts: [] }))).toEqual(["env-file"]);
  });

  it("compares hosts without case and does not forbid the production host itself", () => {
    const dist = build({ "assets/main.js": `"HTTPS://ProdProjectRef.supabase.co"` });
    expect(scanDist({ dist, expectUrl: PROD, forbidHosts: ["PRODPROJECTREF.supabase.co", ""] }).findings).toEqual([]);
  });

  it("says so when the folder is not a build or the expected address is not an address", () => {
    expect(kinds(scanDist({ dist: join(tmpdir(), "no-such-dist-folder"), expectUrl: PROD }))).toEqual(["missing-dist"]);
    expect(kinds(scanDist({ dist: build({}), expectUrl: "prodprojectref" }))).toEqual(["missing-expected-host"]);
  });
});

describe("helpers", () => {
  it("hostOf and envValue", () => {
    expect(hostOf("https://A.supabase.co/x")).toBe("a.supabase.co");
    expect(hostOf("nope")).toBeNull();
    expect(envValue("# c\nVITE_SUPABASE_URL=https://a.supabase.co\nVITE_SUPABASE_PUBLISHABLE_KEY=\n", "VITE_SUPABASE_URL")).toBe("https://a.supabase.co");
    expect(envValue("VITE_SUPABASE_PUBLISHABLE_KEY=\n", "VITE_SUPABASE_PUBLISHABLE_KEY")).toBeNull();
    expect(envValue("", "X")).toBeNull();
  });
});

describe("command line", () => {
  const run = (args, env = {}) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env: { PATH: process.env.PATH, ...env } });

  it("exit 0 for a clean build, reading the dev host to forbid from the env file", () => {
    const dist = build({ "assets/main.js": `"${PROD}"` });
    const envFile = join(dist, "..", `${made.length}.env.test`);
    writeFileSync(envFile, `VITE_SUPABASE_URL=https://${DEV}\n`);
    const r = run(["--dist", dist, "--expect-url", PROD, "--dev-env", envFile]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain("check-prod-bundle: ok");
    rmSync(envFile);
  });

  it("exit 1 with a readable list when the dev host from the env file is in the build; the key is not printed", () => {
    const secret = jwt("service_role");
    const dist = build({ "assets/main.js": `"${PROD}";"https://${DEV}";"${secret}"` });
    const envFile = join(dist, "..", `${made.length}.env.test`);
    writeFileSync(envFile, `VITE_SUPABASE_URL=https://${DEV}\n`);
    const r = run(["--dist", dist, "--expect-url", PROD, "--dev-env", envFile]);
    expect(r.status).toBe(1);
    expect(r.stderr).toContain("[forbidden-host]");
    expect(r.stderr).toContain("[service-role-jwt]");
    expect(r.stderr + r.stdout).not.toContain(secret);
    rmSync(envFile);
  });

  it("exit 2 for wrong usage, a missing build or a missing env file", () => {
    expect(run(["--dist", "x"]).status).toBe(2);
    expect(run(["--bogus", "1", "--expect-url", PROD]).status).toBe(2);
    expect(run(["--dist", join(tmpdir(), "no-such-dist"), "--expect-url", PROD, "--dev-env", "none"]).status).toBe(2);
    expect(run(["--dist", build({}), "--expect-url", PROD, "--dev-env", join(tmpdir(), "no-such.env")]).status).toBe(2);
  });

  it("takes the expected address from EXPECT_SUPABASE_URL", () => {
    const dist = build({ "assets/main.js": `"${PROD}"` });
    expect(run(["--dist", dist, "--dev-env", "none"], { EXPECT_SUPABASE_URL: PROD }).status).toBe(0);
  });
});
