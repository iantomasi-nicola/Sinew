import { describe, expect, it } from "vitest";
import { importErrorKey, passphraseProblem } from "./SecretsBackup";
import { SECRETS_MESSAGES } from "./messages";

describe("keys backup screen", () => {
  it("rejects an empty, short or mismatched passphrase and accepts a good one", () => {
    expect(passphraseProblem("", "")).toBe("secrets.err.empty");
    expect(passphraseProblem("short", "short")).toBe("secrets.tooShort");
    expect(passphraseProblem("long enough", "long enough!")).toBe("secrets.mismatch");
    expect(passphraseProblem("long enough", "long enough")).toBeNull();
  });
  it("every import failure has a sentence for the person, and none shows a code or a reason", () => {
    const keys = [
      importErrorKey({ code: "wrong-passphrase-or-tampered" }),
      importErrorKey({ code: "malformed", reason: "ciphertext: not base64" }),
      importErrorKey({ code: "unsupported-version", reason: "version 9" }),
    ];
    expect(new Set(keys).size).toBe(3);
    for (const locale of ["it", "en"] as const) for (const key of keys) expect(SECRETS_MESSAGES[locale][key]).not.toMatch(/base64|version \d|AES|GCM|PBKDF/);
  });
});
