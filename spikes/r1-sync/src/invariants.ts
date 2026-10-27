import { compareHlc, encodeHlc } from "./hlc";
import type { Key, RowVersion } from "./protocol";
import type { Outcome, WriteRecord } from "./simulation";

const versionId = (v: { key: Key; hlc: RowVersion["hlc"] }): string => `${v.key}@${encodeHlc(v.hlc)}`;
const same = (a: RowVersion | undefined, b: RowVersion | undefined): boolean =>
  a !== undefined && b !== undefined && a.value === b.value && compareHlc(a.hlc, b.hlc) === 0;

/**
 * Checks an outcome against properties derived from the writes alone, not
 * from the server, so a wrong server cannot vouch for itself. Returns the
 * list of violations (empty = all properties hold).
 */
export function violations(outcome: Outcome, maxFutureSkewMs: number): string[] {
  const errors: string[] = [];
  const server = outcome.server.snapshot();

  // Liveness: after the network heals the system reaches a fixed point.
  if (!outcome.quiescent) errors.push("no quiescence after healing");

  // P1 convergence: every device shows exactly the server state.
  for (const client of outcome.clients) {
    const local = client.state();
    const keys = new Set([...server.keys(), ...local.keys()]);
    for (const key of keys) {
      if (!same(local.get(key), server.get(key))) errors.push(`P1 ${client.id} diverges on ${key}`);
    }
  }

  // Versions the server considered (not refused as from the future).
  const received = new Set(outcome.server.receivedVersions().map(versionId));
  const effective = outcome.writes.filter((w) => received.has(versionId(w)));

  // P2 last-writer-wins oracle: each key holds its highest-stamped write.
  const winners = new Map<Key, WriteRecord>();
  for (const w of effective) {
    const best = winners.get(w.key);
    if (best === undefined || compareHlc(w.hlc, best.hlc) > 0) winners.set(w.key, w);
  }
  for (const key of new Set([...winners.keys(), ...server.keys()])) {
    const expected = winners.get(key);
    const actual = server.get(key);
    if (expected === undefined || actual === undefined || !same(expected, actual)) {
      const show = (v: RowVersion | undefined): string => (v === undefined ? "none" : `${v.value ?? "∅"}@${encodeHlc(v.hlc)}`);
      errors.push(`P2 ${key}: expected ${show(expected)}, server has ${show(actual)}`);
    }
  }

  // P2b no lost intent: each device's latest write per key reached the server.
  const latestIntent = new Map<string, WriteRecord>();
  for (const w of outcome.writes) latestIntent.set(`${w.client}|${w.key}`, w);
  for (const w of latestIntent.values()) {
    if (!received.has(versionId(w))) errors.push(`P2b latest write of ${w.client} on ${w.key} never reached the server`);
  }

  // P3 audit: every version the server received is current or kept in history.
  const history = outcome.server.historyVersions();
  for (const v of outcome.server.receivedVersions()) {
    const current = server.get(v.key);
    const isCurrent = current !== undefined && compareHlc(current.hlc, v.hlc) === 0;
    if (!isCurrent && !history.has(versionId(v))) errors.push(`P3 ${versionId(v)} silently dropped`);
  }

  // P4 session order: a device's effective writes are stamped in issue order.
  const byClient = new Map<string, WriteRecord[]>();
  for (const w of effective) byClient.set(w.client, [...(byClient.get(w.client) ?? []), w]);
  for (const [client, list] of byClient) {
    list.sort((a, b) => a.order - b.order);
    for (let i = 1; i < list.length; i++) {
      const prev = list[i - 1];
      const cur = list[i];
      if (prev !== undefined && cur !== undefined && compareHlc(prev.hlc, cur.hlc) >= 0) {
        errors.push(`P4 ${client}: write #${cur.order} stamped before write #${prev.order}`);
      }
    }
  }

  // P5 bounded clocks: no stored stamp was further in the future than allowed.
  for (const [id, acceptedAt] of outcome.server.acceptanceTimes()) {
    const v = outcome.server.receivedVersions().find((r) => versionId(r) === id);
    if (v !== undefined && v.hlc.wall > acceptedAt + maxFutureSkewMs) errors.push(`P5 ${id} accepted from the future`);
  }

  return errors;
}
