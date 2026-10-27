import { describe, expect, it } from "vitest";
import { createMemoryStore } from "./memory-store";
import { exportSecrets, importSecrets, PBKDF2_ITERATIONS, SECRETS_FORMAT } from "./secrets";
import { makeContext } from "./test-support/fixtures";

/** Enough rounds to exercise the code path; the production default is checked once below. */
const FAST = 1_000;

async function withSecrets() {
  const ctx = makeContext(createMemoryStore());
  await ctx.store.setSecret("ai-key", "synthetic-ai-key-123");
  await ctx.store.setSecret("intervals", "synthetic-intervals-456");
  await ctx.store.setSecret("scale-bind-key", "synthetic-bind-789");
  return ctx;
}

describe("secrets export", () => {
  it("round-trips through a passphrase into another device", async () => {
    const source = await withSecrets();
    const file = await exportSecrets(source, "correct horse battery staple", FAST);
    expect(file.ok).toBe(true);
    if (!file.ok) return;

    const target = makeContext(createMemoryStore());
    await target.store.setSecret("kept", "stays");
    const imported = await importSecrets(target, file.value, "correct horse battery staple");
    expect(imported).toEqual({ ok: true, value: ["ai-key", "intervals", "scale-bind-key"] });
    expect(await target.store.secrets()).toEqual({ ...(await source.store.secrets()), kept: "stays" });
  });

  it("is a versioned envelope that does not contain the secrets in the clear", async () => {
    const file = await exportSecrets(await withSecrets(), "pw", FAST);
    const text = file.ok ? file.value : "";
    expect(text).not.toContain("synthetic");
    expect(text).not.toContain("ai-key");
    expect(JSON.parse(text)).toMatchObject({
      format: SECRETS_FORMAT,
      version: 1,
      kdf: { name: "PBKDF2", hash: "SHA-256", iterations: FAST },
      cipher: { name: "AES-GCM" },
    });
  });

  it("uses the OWASP minimum number of PBKDF2 rounds by default and records it in the file", async () => {
    const file = await exportSecrets(await withSecrets(), "pw");
    expect(PBKDF2_ITERATIONS).toBe(600_000);
    expect(file.ok && (JSON.parse(file.value) as { kdf: { iterations: number } }).kdf.iterations).toBe(600_000);
  });

  it("uses a fresh salt and IV each time", async () => {
    const ctx = await withSecrets();
    const a = await exportSecrets(ctx, "pw", FAST);
    const b = await exportSecrets(ctx, "pw", FAST);
    expect(a.ok && b.ok && a.value !== b.value).toBe(true);
  });

  it("refuses an empty passphrase", async () => {
    expect(await exportSecrets(await withSecrets(), "", FAST)).toEqual({ ok: false, error: { code: "empty-passphrase" } });
  });

  it("treats the same passphrase typed in different Unicode forms as equal", async () => {
    const ctx = await withSecrets();
    const file = await exportSecrets(ctx, "café", FAST);
    const target = makeContext(createMemoryStore());
    expect((await importSecrets(target, file.ok ? file.value : "", "café")).ok).toBe(true);
  });
});

describe("secrets import refuses without storing anything", () => {
  async function exported(): Promise<string> {
    const file = await exportSecrets(await withSecrets(), "right", FAST);
    return file.ok ? file.value : "";
  }

  async function expectNothingStored(text: string, passphrase: string, code: string): Promise<void> {
    const target = makeContext(createMemoryStore());
    expect(await importSecrets(target, text, passphrase)).toMatchObject({ ok: false, error: { code } });
    expect(await target.store.secrets()).toEqual({});
    expect(await target.store.listQuarantine()).toEqual([]);
  }

  it("with the wrong passphrase", async () => {
    await expectNothingStored(await exported(), "wrong", "wrong-passphrase-or-tampered");
  });

  it("when the ciphertext was altered", async () => {
    const envelope = JSON.parse(await exported()) as { ciphertext: string };
    const bytes = Uint8Array.from(atob(envelope.ciphertext), (c) => c.charCodeAt(0));
    bytes[0] = (bytes[0] ?? 0) ^ 1;
    envelope.ciphertext = btoa(String.fromCharCode(...bytes));
    await expectNothingStored(JSON.stringify(envelope), "right", "wrong-passphrase-or-tampered");
  });

  it("when the header was altered (the iteration count is part of the key)", async () => {
    const envelope = JSON.parse(await exported()) as { kdf: { iterations: number } };
    envelope.kdf.iterations += 1;
    await expectNothingStored(JSON.stringify(envelope), "right", "wrong-passphrase-or-tampered");
  });

  it("for a file from a future version", async () => {
    const envelope = JSON.parse(await exported()) as { version: number };
    envelope.version = 2;
    await expectNothingStored(JSON.stringify(envelope), "right", "unsupported-version");
  });

  it.each([
    ["malformed JSON", "{\"format\":"],
    ["a data backup", JSON.stringify({ format: "sinew-backup", version: 1 })],
    ["invalid base64", JSON.stringify({ format: SECRETS_FORMAT, version: 1, kdf: { name: "PBKDF2", hash: "SHA-256", iterations: 1000, salt: "***" }, cipher: { name: "AES-GCM", iv: "AAAA" }, ciphertext: "AAAA" })],
  ])("for %s", async (_, text) => {
    await expectNothingStored(text, "right", "malformed");
  });
});
