const pad = (n: number): string => String(n).padStart(2, "0");

/** `5:21` from seconds per kilometre. */
export function paceText(secondsPerKm: number): string {
  const total = Math.round(secondsPerKm);
  return `${Math.floor(total / 60)}:${pad(total % 60)}`;
}
