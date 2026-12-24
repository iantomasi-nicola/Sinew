import { describe, expect, it } from "vitest";
import { planLegacyImport } from "./legacy-import";
import { isSecretName, withoutSecretValues } from "./secret-names";
import { legacyBackup } from "./test-support/legacy-fixture";

const SECRET = "synthetic-secret-123456";

describe("secret names", () => {
  it("recognises the names keys and tokens go by, in any style, and not ordinary words", () => {
    for (const name of ["key", "apiKey", "api_key", "APIKEY", "mapKey", "authToken", "access-token", "clientSecret", "password", "bindKey", "bind key", "serviceRole", "Authorization"]) expect(isSecretName(name), name).toBe(true);
    for (const name of ["name", "monkey", "keyboard", "tokens", "days", "kcal", "keto"]) expect(isSecretName(name), name).toBe(false);
  });

  it("drops the text of those properties at any depth and keeps everything else, hostile names included", () => {
    const input: unknown = JSON.parse(`{"a":[{"apiKey":"${SECRET}","n":1}],"key":7,"token":"","__proto__":{"secret":"${SECRET}"},"t":"x"}`);
    const clean = withoutSecretValues(input);
    expect(JSON.stringify(clean)).toBe('{"a":[{"apiKey":"[removed]","n":1}],"key":7,"token":"","__proto__":{"secret":"[removed]"},"t":"x"}');
    expect(({} as Record<string, unknown>)["secret"]).toBeUndefined();
    let deep: unknown = "x";
    for (let i = 0; i < 10_000; i += 1) deep = [deep];
    expect(() => withoutSecretValues(deep)).not.toThrow();
  });

  it("a key in a part or a setting the importer does not know never reaches the quarantine", () => {
    const file = legacyBackup();
    const settings = { ...(file["settings"] as Record<string, unknown>), scale: { bindKey: SECRET, name: "S400" }, cloudToken: SECRET };
    const plan = planLegacyImport({ ...file, settings, vault: { apiKey: SECRET, shelf: 2 } });
    expect(plan.ok && plan.value.quarantine.some((q) => q.path === "vault" && JSON.stringify(q.payload).includes('"shelf":2'))).toBe(true);
    expect(JSON.stringify(plan)).toContain('"name":"S400"');
    expect(JSON.stringify(plan)).not.toContain(SECRET);
  });
});
