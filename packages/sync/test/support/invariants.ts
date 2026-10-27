import { canonicalSame } from "./same";
import { versionId } from "./server";
import type { Outcome, WriteRecord } from "./world";

const keyOf = (r: { readonly collection: string; readonly id: string }): string => `${r.collection}/${r.id}`;

/**
 * The properties of the R1 simulator (spikes/r1-sync/src/invariants.ts),
 * checked on the real client. They are derived from the writes alone, not
 * from the server, so a wrong server cannot vouch for itself. Returns the
 * violations (empty = all hold).
 */
export function violations(outcome: Outcome, maxFutureSkewMs: number): string[] {
  const errors: string[] = [...outcome.anomalies];
  const server = outcome.server.snapshot();

  // Liveness: after the network heals the system reaches a fixed point.
  if (!outcome.quiescent) errors.push("no quiescence after healing");

  // P1 convergence: every device shows exactly the server state; nothing is stuck in quarantine or left behind.
  for (const device of outcome.devices) {
    const local = new Map(device.records.map((r) => [keyOf(r), r]));
    for (const key of new Set([...server.keys(), ...local.keys()])) {
      if (!canonicalSame(local.get(key), server.get(key))) errors.push(`P1 ${device.id} diverges on ${key}`);
    }
    if (device.quarantined > 0) errors.push(`P1 ${device.id} quarantined ${device.quarantined} rows`);
    if (device.restorePoints > 0) errors.push(`${device.id} kept ${device.restorePoints} restore points from re-stamping`);
  }

  // Versions the server considered (not refused as from the future).
  const received = new Set(outcome.server.receivedVersions().map(versionId));
  const effective = outcome.writes.filter((w) => received.has(versionId(w)));

  // P2 last-writer-wins oracle: each key holds its highest-stamped write.
  const winners = new Map<string, WriteRecord>();
  for (const w of effective) {
    const best = winners.get(keyOf(w));
    if (best === undefined || w.hlc > best.hlc) winners.set(keyOf(w), w);
  }
  for (const key of new Set([...winners.keys(), ...server.keys()])) {
    const expected = winners.get(key);
    const actual = server.get(key);
    if (!canonicalSame(expected, actual)) errors.push(`P2 ${key}: expected ${expected?.hlc ?? "none"}, server has ${actual?.hlc ?? "none"}`);
  }

  // P2b no lost intent: each device's latest write per key reached the server.
  const latestIntent = new Map<string, WriteRecord>();
  for (const w of outcome.writes) latestIntent.set(`${w.client}|${keyOf(w)}`, w);
  for (const w of latestIntent.values()) {
    if (!received.has(versionId(w))) errors.push(`P2b latest write of ${w.client} on ${keyOf(w)} never reached the server`);
  }

  // P3 audit: every version the server received is current or kept in history.
  const history = outcome.server.historyVersions();
  for (const v of outcome.server.receivedVersions()) {
    const current = server.get(keyOf(v));
    if (current?.hlc !== v.hlc && !history.has(versionId(v))) errors.push(`P3 ${versionId(v)} silently dropped`);
  }

  // P4 session order: a device's effective writes are stamped in issue order.
  const byClient = new Map<string, WriteRecord[]>();
  for (const w of effective) byClient.set(w.client, [...(byClient.get(w.client) ?? []), w]);
  for (const [client, list] of byClient) {
    list.sort((a, b) => a.order - b.order);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1];
      const cur = list[i];
      if (prev !== undefined && cur !== undefined && prev.hlc >= cur.hlc) errors.push(`P4 ${client}: write #${cur.order} stamped before write #${prev.order}`);
    }
  }

  // P5 bounded clocks: no stored stamp was further in the future than allowed.
  for (const [id, acceptedAt] of outcome.server.acceptanceTimes()) {
    const wall = Number(id.slice(id.indexOf("@") + 1, id.indexOf("@") + 16));
    if (wall > acceptedAt + maxFutureSkewMs) errors.push(`P5 ${id} accepted from the future`);
  }

  return errors;
}
