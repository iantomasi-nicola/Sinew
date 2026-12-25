/**
 * What a person types for a running test. A time is `mm:ss` or `h:mm:ss`; a distance is kilometres with a comma or a dot. Empty means «not typed»
 * (`undefined`), anything that is not a time or a distance is `null`: never a guess and never a 0.
 */
const TIME = /^(?:(\d{1,2}):)?([0-5]?\d):([0-5]\d)$/;

export function parseTestTime(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  const match = TIME.exec(trimmed);
  if (match === null) return null;
  const seconds = Number(match[1] ?? 0) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  return seconds > 0 ? seconds : null;
}

export function parseTestKm(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (trimmed === "") return undefined;
  if (!/^\d{1,3}(?:[.,]\d{1,3})?$/.test(trimmed)) return null;
  const meters = Math.round(Number(trimmed.replace(",", ".")) * 1000);
  return meters > 0 ? meters : null;
}

/** `m:ss`, or `h:mm:ss` from an hour on. */
export function formatTestTime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.round(seconds % 60);
  const two = (n: number): string => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}
