import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { DeterministicNetwork, replayNetwork } from './network.js';
import type { NetworkAction } from './network.js';

type Fault = Readonly<{ type: 'deliver' | 'drop' | 'duplicate'; selection: number }>;
const faultArbitrary: fc.Arbitrary<Fault> = fc.record({
  type: fc.constantFrom('deliver', 'drop', 'duplicate'),
  selection: fc.nat({ max: 10_000 }),
});

function applyFaults<T>(network: DeterministicNetwork<T>, faults: readonly Fault[]): void {
  for (const fault of faults) {
    const pending = network.pending();
    if (pending.length === 0) break;
    const selected = pending[fault.selection % pending.length];
    if (selected === undefined) throw new Error('Invalid test schedule');
    network.apply({ type: fault.type, deliveryId: selected.deliveryId });
  }
}

describe('deterministic network transport', () => {
  it('drops, duplicates and reorders messages only as explicitly scheduled', () => {
    const network = new DeterministicNetwork<string>();
    for (const payload of ['a', 'b', 'c']) {
      network.apply({ type: 'send', from: 'phone', to: 'tablet', payload });
    }
    network.apply({ type: 'duplicate', deliveryId: 2 });
    network.apply({ type: 'drop', deliveryId: 1 });
    for (const deliveryId of [4, 3, 2]) network.apply({ type: 'deliver', deliveryId });

    const delivered = network.trace().filter((event) => event.action.type === 'deliver');
    expect(delivered.map((event) => event.envelope.payload)).toEqual(['b', 'c', 'b']);
    expect(delivered.map((event) => event.envelope.messageId)).toEqual([2, 3, 2]);
    expect(delivered.map((event) => event.envelope.deliveryId)).toEqual([4, 3, 2]);
    expect(network.pending()).toEqual([]);
    expect(network.trace().map((event) => event.step)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('preserves logical identity and route when duplicating a duplicate', () => {
    const network = new DeterministicNetwork<string>();
    network.apply({ type: 'send', from: 'phone', to: 'tablet', payload: 'record' });
    network.apply({ type: 'duplicate', deliveryId: 1 });
    const event = network.apply({ type: 'duplicate', deliveryId: 2 });
    expect(event.envelope).toEqual({
      deliveryId: 3, messageId: 1, from: 'phone', to: 'tablet', payload: 'record',
    });
    expect(network.pending()).toHaveLength(3);
  });

  it('keeps a disconnected recipient pending without silently repairing delivery', () => {
    const network = new DeterministicNetwork<string>();
    network.apply({ type: 'send', from: 'phone', to: 'offline-tablet', payload: 'record' });
    const before = network.trace();
    expect(network.pending()).toHaveLength(1);
    expect(network.trace()).toEqual(before);
    expect(before.every((event) => event.action.type !== 'deliver')).toBe(true);
  });

  it.each(['deliver', 'drop', 'duplicate'] as const)(
    'rejects %s of a consumed delivery without changing state',
    (type) => {
      const network = new DeterministicNetwork<string>();
      network.apply({ type: 'send', from: 'a', to: 'b', payload: 'record' });
      network.apply({ type: 'deliver', deliveryId: 1 });
      const before = network.trace();
      expect(() => network.apply({ type, deliveryId: 1 })).toThrow('not pending');
      expect(network.trace()).toEqual(before);
      expect(network.pending()).toEqual([]);
      expect(network.apply({ type: 'send', from: 'a', to: 'b', payload: 'next' }).envelope.deliveryId)
        .toBe(2);
    },
  );

  it('isolates queued payloads and history from caller mutations', () => {
    const network = new DeterministicNetwork<{ values: number[] }>();
    const payload = { values: [1] };
    const sent = network.apply({ type: 'send', from: 'a', to: 'b', payload });
    payload.values.push(2);
    sent.envelope.payload.values.push(3);
    const pending = network.pending()[0];
    if (pending === undefined) throw new Error('Missing queued message');
    pending.payload.values.push(4);
    const history = network.trace()[0];
    if (history === undefined || history.action.type !== 'send') throw new Error('Missing send');
    history.action.payload.values.push(5);

    const delivered = network.apply({ type: 'deliver', deliveryId: 1 });
    expect(delivered.envelope.payload).toEqual({ values: [1] });
    expect(network.trace()[0]?.envelope.payload).toEqual({ values: [1] });
    expect(replayNetwork(network.trace().map((event) => event.action)).trace())
      .toEqual(network.trace());
  });

  it('replays generated fault schedules with the same envelopes, order and pending queue', () => {
    fc.assert(fc.property(
      fc.array(fc.string(), { minLength: 1, maxLength: 20 }),
      fc.array(faultArbitrary, { maxLength: 80 }),
      (payloads, faults) => {
        const network = new DeterministicNetwork<string>();
        for (const payload of payloads) {
          network.apply({ type: 'send', from: 'a', to: 'b', payload });
        }
        applyFaults(network, faults);
        const replay = replayNetwork(network.trace().map((event) => event.action));
        expect(replay.trace()).toEqual(network.trace());
        expect(replay.pending()).toEqual(network.pending());
      },
    ), { seed: 20261029, numRuns: 200 });
  });

  it('accounts for every delivery exactly once as pending, delivered or dropped', () => {
    fc.assert(fc.property(
      fc.integer({ min: 1, max: 20 }),
      fc.array(faultArbitrary, { maxLength: 80 }),
      (messageCount, faults) => {
        const network = new DeterministicNetwork<number>();
        for (let payload = 0; payload < messageCount; payload += 1) {
          network.apply({ type: 'send', from: 'a', to: 'b', payload });
        }
        applyFaults(network, faults);
        const trace = network.trace();
        const created = trace.filter((event) =>
          event.action.type === 'send' || event.action.type === 'duplicate');
        const consumed = trace.filter((event) =>
          event.action.type === 'deliver' || event.action.type === 'drop');
        const accountedIds = [
          ...network.pending().map((envelope) => envelope.deliveryId),
          ...consumed.map((event) => event.envelope.deliveryId),
        ];

        expect(new Set(accountedIds).size).toBe(accountedIds.length);
        expect(accountedIds.toSorted((a, b) => a - b))
          .toEqual(created.map((event) => event.envelope.deliveryId));
        for (const event of trace) {
          expect(event.envelope.payload).toBe(event.envelope.messageId - 1);
        }
      },
    ), { seed: 20261030, numRuns: 200 });
  });
});

describe('transport calibration with synthetic grow-only sets, not a sync adapter', () => {
  it('exposes missing data when a dropped update is never resent', () => {
    const network = replayNetwork<string>([
      { type: 'send', from: 'phone', to: 'tablet', payload: 'record' },
      { type: 'drop', deliveryId: 1 },
    ]);
    const recipient = new Set(network.trace()
      .filter((event) => event.action.type === 'deliver')
      .map((event) => event.envelope.payload));
    expect(recipient).not.toEqual(new Set(['record']));
  });

  it('exposes a duplicate-sensitive receiver while an idempotent set keeps one record', () => {
    const actions: NetworkAction<string>[] = [
      { type: 'send', from: 'phone', to: 'tablet', payload: 'record' },
      { type: 'duplicate', deliveryId: 1 },
      { type: 'deliver', deliveryId: 2 },
      { type: 'deliver', deliveryId: 1 },
    ];
    const received = replayNetwork(actions).trace()
      .filter((event) => event.action.type === 'deliver')
      .map((event) => event.envelope.payload);
    expect(received).toEqual(['record', 'record']);
    expect(new Set(received)).toEqual(new Set(['record']));
  });

  it('converges synthetic sets only after an explicit complete resend and fair delivery', () => {
    fc.assert(fc.property(
      fc.integer({ min: 2, max: 4 }),
      fc.integer({ min: 1, max: 12 }),
      fc.array(faultArbitrary, { maxLength: 60 }),
      (replicaCount, recordCount, faults) => {
        const network = new DeterministicNetwork<string>();
        const replicas = new Map<string, Set<string>>(Array.from({ length: replicaCount }, (_, index) =>
          [`replica-${index}`, new Set<string>()] as const));
        const records = Array.from({ length: recordCount }, (_, index) => ({
          id: `record-${index}`, owner: `replica-${index % replicaCount}`,
        }));
        for (const record of records) replicas.get(record.owner)?.add(record.id);
        const sendAll = (): void => {
          for (const record of records) {
            for (const to of replicas.keys()) {
              if (to !== record.owner) {
                network.apply({ type: 'send', from: record.owner, to, payload: record.id });
              }
            }
          }
        };
        sendAll();
        applyFaults(network, faults);
        sendAll(); // Explicit repair: the transport never invents retries.
        for (const envelope of network.pending().toReversed()) {
          network.apply({ type: 'deliver', deliveryId: envelope.deliveryId });
        }
        for (const event of network.trace()) {
          if (event.action.type === 'deliver') {
            const recipient = replicas.get(event.envelope.to);
            if (recipient === undefined) throw new Error('Unknown test recipient');
            recipient.add(event.envelope.payload);
          }
        }

        const expected = new Set(records.map((record) => record.id));
        for (const replica of replicas.values()) expect(replica).toEqual(expected);
        expect(network.pending()).toEqual([]);
      },
    ), { seed: 20261031, numRuns: 200 });
  });
});
