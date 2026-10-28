/*
  The intervals.icu credentials live ONLY in the device secrets of the store (`store.secrets()`): never in a synced
  collection, in the outbox, in a backup, in git, in a log or in a test fixture of a real person. The athlete id is
  kept with the key because both together are what the service asks for.
*/

export const ICU_ATHLETE_SECRET = "intervals.athleteId";
export const ICU_KEY_SECRET = "intervals.apiKey";

const ATHLETE_ID = /^[A-Za-z0-9_-]{1,32}$/;
const API_KEY = /^[A-Za-z0-9_.-]{8,128}$/;

/** The athlete id as pasted (the person copies «i12345» from the settings page), or `null` when it cannot be one. */
export function cleanAthleteId(raw: string): string | null {
  const id = raw.trim();
  return ATHLETE_ID.test(id) ? id : null;
}

/** The API key as pasted, or `null` when it cannot be one. Whitespace around it is dropped; inside it, never allowed. */
export function cleanApiKey(raw: string): string | null {
  const key = raw.trim();
  return API_KEY.test(key) ? key : null;
}

/** Only the last four characters are ever shown. */
export function maskKey(key: string): string {
  return key.length <= 4 ? "••••" : `••••${key.slice(-4)}`;
}

export interface IcuCredentials {
  readonly athleteId: string;
  readonly apiKey: string;
}

export type SecretsPort = Readonly<{
  secrets(): Promise<Readonly<Record<string, string>>>;
  setSecret(name: string, value: string): Promise<void>;
  deleteSecret(name: string): Promise<void>;
}>;

/** What the device holds: both values, or `null` when either is missing or malformed (a half-saved pair is not a connection). */
export async function readCredentials(port: SecretsPort): Promise<IcuCredentials | null> {
  const secrets = await port.secrets();
  const athleteId = cleanAthleteId(secrets[ICU_ATHLETE_SECRET] ?? "");
  const apiKey = cleanApiKey(secrets[ICU_KEY_SECRET] ?? "");
  return athleteId === null || apiKey === null ? null : { athleteId, apiKey };
}

export async function saveCredentials(port: SecretsPort, credentials: IcuCredentials): Promise<void> {
  await port.setSecret(ICU_ATHLETE_SECRET, credentials.athleteId);
  await port.setSecret(ICU_KEY_SECRET, credentials.apiKey);
}

export async function deleteCredentials(port: SecretsPort): Promise<void> {
  await port.deleteSecret(ICU_KEY_SECRET);
  await port.deleteSecret(ICU_ATHLETE_SECRET);
}
