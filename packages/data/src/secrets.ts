import { z } from "zod";
import type { DataContext } from "./context";
import { describeIssues } from "./record";
import { err, ok, type Result } from "@sinew/domain";

/**
 * Optional, explicit export of the device secrets (AI keys, intervals.icu key,
 * scale bind key). They never travel with a normal backup: this is a separate
 * call, and the file is encrypted with a passphrase (PBKDF2-HMAC-SHA256 into
 * an AES-256-GCM key, via WebCrypto). The passphrase is not stored anywhere.
 */
export const SECRETS_FORMAT = "sinew-secrets";
export const SECRETS_VERSION = 1;
/** OWASP 2023 minimum for PBKDF2-HMAC-SHA256. The envelope records the value used, so it can be raised later. */
export const PBKDF2_ITERATIONS = 600_000;
const MAX_ITERATIONS = 10_000_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
/** Binds the ciphertext to this format and version: a file cannot be replayed as something else. */
const ASSOCIATED_DATA = new TextEncoder().encode(`${SECRETS_FORMAT}:${SECRETS_VERSION}`);

function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

const Base64 = z.string().refine((text) => {
  try {
    atob(text);
    return true;
  } catch {
    return false;
  }
}, "not base64");

const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), (char) => char.charCodeAt(0));

const Envelope = z.object({
  format: z.literal(SECRETS_FORMAT),
  version: z.number().int(),
  kdf: z.object({ name: z.literal("PBKDF2"), hash: z.literal("SHA-256"), iterations: z.number().int().min(1).max(MAX_ITERATIONS), salt: Base64 }),
  cipher: z.object({ name: z.literal("AES-GCM"), iv: Base64 }),
  ciphertext: Base64,
});

const Plaintext = z.record(z.string().min(1), z.string());

/** NFKC so the same passphrase typed on iPad, Android or Linux derives the same key. */
async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase.normalize("NFKC")), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

export type SecretsExportError = { readonly code: "empty-passphrase" };

/** Encrypt every device secret into a text file. `iterations` is for tests; production uses the default. */
export async function exportSecrets(ctx: DataContext, passphrase: string, iterations: number = PBKDF2_ITERATIONS): Promise<Result<string, SecretsExportError>> {
  if (passphrase.length === 0) return err({ code: "empty-passphrase" });
  const salt = ctx.randomBytes(SALT_BYTES);
  const iv = ctx.randomBytes(IV_BYTES);
  const key = await deriveKey(passphrase, salt, iterations);
  const plaintext = new TextEncoder().encode(JSON.stringify(await ctx.store.secrets()));
  const ciphertext = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: ASSOCIATED_DATA }, key, plaintext);
  return ok(
    JSON.stringify({
      format: SECRETS_FORMAT,
      version: SECRETS_VERSION,
      kdf: { name: "PBKDF2", hash: "SHA-256", iterations, salt: toBase64(salt) },
      cipher: { name: "AES-GCM", iv: toBase64(iv) },
      ciphertext: toBase64(new Uint8Array(ciphertext)),
    }),
  );
}

export type SecretsImportError =
  | { readonly code: "malformed"; readonly reason: string }
  | { readonly code: "unsupported-version"; readonly reason: string }
  /** AES-GCM cannot tell the two apart: the key is wrong or the file was altered. */
  | { readonly code: "wrong-passphrase-or-tampered" };

/**
 * Decrypt a secrets file and store its secrets (existing names are replaced,
 * others kept). On any error nothing is stored; the file is not a data
 * backup, so there is nothing to quarantine.
 */
export async function importSecrets(ctx: DataContext, text: string, passphrase: string): Promise<Result<readonly string[], SecretsImportError>> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (cause) {
    return err({ code: "malformed", reason: cause instanceof Error ? cause.message : "not valid JSON" });
  }
  const version = typeof parsed === "object" && parsed !== null ? (parsed as { version?: unknown }).version : undefined;
  if (typeof version === "number" && version !== SECRETS_VERSION) return err({ code: "unsupported-version", reason: `version ${version}, this app reads ${SECRETS_VERSION}` });
  const envelope = Envelope.safeParse(parsed);
  if (!envelope.success) return err({ code: "malformed", reason: describeIssues(envelope.error) });
  const { kdf, cipher, ciphertext } = envelope.data;
  let secrets: Record<string, string>;
  try {
    const key = await deriveKey(passphrase, fromBase64(kdf.salt), kdf.iterations);
    const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(cipher.iv), additionalData: ASSOCIATED_DATA }, key, fromBase64(ciphertext));
    const decoded = Plaintext.safeParse(JSON.parse(new TextDecoder().decode(plaintext)));
    if (!decoded.success) return err({ code: "malformed", reason: describeIssues(decoded.error) });
    secrets = decoded.data;
  } catch {
    return err({ code: "wrong-passphrase-or-tampered" });
  }
  for (const [name, value] of Object.entries(secrets)) await ctx.store.setSecret(name, value);
  return ok(Object.keys(secrets));
}
