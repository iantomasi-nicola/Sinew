import { hexFromBytes, parseBindKey, parseMac } from "@sinew/domain";

/*
  The bind key of the scale is a SECRET. It lives only in the device secrets of the store (`store.secrets()`): never in a
  synced collection, in the outbox, in a backup, in a log, in git or in a test fixture of a real person. The only way out is
  the separate, passphrase-encrypted secrets export (no screen yet, SNW-2003). The MAC address is kept next to it because the decoder needs
  it when a frame does not carry its own; it is not secret by itself but it is not shared either.
*/

export const SCALE_KEY_SECRET = "scale.bindKey";
export const SCALE_MAC_SECRET = "scale.mac";

export type SecretsPort = Readonly<{
  secrets(): Promise<Readonly<Record<string, string>>>;
  setSecret(name: string, value: string): Promise<void>;
  deleteSecret(name: string): Promise<void>;
}>;

/** What the device holds, already as bytes; `null` for what is missing or no longer valid. */
export type ScaleSecrets = Readonly<{ key: Uint8Array | null; mac: Uint8Array | null }>;

export async function readScaleSecrets(port: SecretsPort): Promise<ScaleSecrets> {
  const secrets = await port.secrets();
  const key = parseBindKey(secrets[SCALE_KEY_SECRET] ?? "");
  const mac = parseMac(secrets[SCALE_MAC_SECRET] ?? "");
  return { key: key.ok ? key.value : null, mac: mac.ok ? mac.value : null };
}

/** The pasted key as 32 lowercase hex characters, or `null` when it cannot be a bind key. Separators and spaces are tolerated. */
export function cleanBindKey(raw: string): string | null {
  const parsed = parseBindKey(raw.replace(/[\s:-]/g, ""));
  return parsed.ok ? hexFromBytes(parsed.value) : null;
}

/** The pasted MAC as 12 lowercase hex characters, `""` when left empty, `null` when it cannot be a MAC. */
export function cleanMac(raw: string): string | null {
  if (raw.trim() === "") return "";
  const parsed = parseMac(raw);
  return parsed.ok ? hexFromBytes(parsed.value) : null;
}

export async function saveScaleSecrets(port: SecretsPort, input: { readonly key: string; readonly mac: string }): Promise<void> {
  await port.setSecret(SCALE_KEY_SECRET, input.key);
  if (input.mac === "") await port.deleteSecret(SCALE_MAC_SECRET);
  else await port.setSecret(SCALE_MAC_SECRET, input.mac);
}

export async function deleteScaleSecrets(port: SecretsPort): Promise<void> {
  await port.deleteSecret(SCALE_KEY_SECRET);
  await port.deleteSecret(SCALE_MAC_SECRET);
}

/** The MAC for display only, as `AA:BB:CC:DD:EE:FF`. */
export function formatMac(mac: Uint8Array): string {
  return (hexFromBytes(mac).match(/../g) ?? []).join(":").toUpperCase();
}
