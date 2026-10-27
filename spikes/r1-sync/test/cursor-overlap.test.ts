import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { SequenceVisibilityModel } from '../src/sequence-visibility-model';

describe('sequence allocation versus commit visibility (R1 model)', () => {
  it('keeps allocated rows invisible until their transaction commits', () => {
    const server = new SequenceVisibilityModel();
    const pending = server.begin('pending');

    expect(server.pull(0, 0)).toEqual([]);
    server.commit(pending);
    expect(server.pull(0, 0)).toEqual([{ id: 'pending', sequence: 1 }]);
  });

  it('exposes a late commit permanently skipped by a high-water cursor', () => {
    const server = new SequenceVisibilityModel();
    const slow = server.begin('slow');
    const fast = server.begin('fast');
    server.commit(fast);

    expect(server.pull(0, 0)).toEqual([{ id: 'fast', sequence: 2 }]);
    server.commit(slow);

    // A successful pull is not proof that every smaller sequence is committed.
    expect(server.pull(2, 0)).toEqual([]);
    expect(server.pull(2, 0)).toEqual([]);
    expect(server.pull(0, 0).map((row) => row.id)).toEqual(['slow', 'fast']);
  });

  it.each([0, 1, 8, 32])(
    'exposes a skipped row even with a fixed overlap of %i sequence values',
    (overlap) => {
      const server = new SequenceVisibilityModel();
      const slow = server.begin('slow');
      for (let index = 0; index < overlap + 2; index += 1) {
        server.commit(server.begin(`fast-${index}`));
      }
      const firstPull = server.pull(0, overlap);
      const cursor = Math.max(...firstPull.map((row) => row.sequence));
      server.commit(slow);

      const nextPull = server.pull(cursor, overlap);
      expect(nextPull.map((row) => row.id)).not.toContain('slow');
      expect(server.pull(0, 0).map((row) => row.id)).toContain('slow');
    },
  );

  it('finds a lost late commit for generated finite windows and commit orders', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 64 }),
        fc.array(fc.integer(), { minLength: 66, maxLength: 100 }),
        (overlap, priorities) => {
          const server = new SequenceVisibilityModel();
          const slow = server.begin('slow');
          const transactions = priorities.map((priority, index) => ({
            priority,
            transaction: server.begin(`fast-${index}`),
          }));
          transactions.sort((a, b) => a.priority - b.priority);
          for (const { transaction } of transactions) server.commit(transaction);

          const firstPull = server.pull(0, overlap);
          const cursor = Math.max(...firstPull.map((row) => row.sequence));
          server.commit(slow);
          const receivedIds = new Set(
            [...firstPull, ...server.pull(cursor, overlap)].map((row) => row.id),
          );

          expect(receivedIds.size).toBe(priorities.length);
          expect(receivedIds.has('slow')).toBe(false);
          expect(server.pull(0, 0)).toHaveLength(priorities.length + 1);
        },
      ),
      { seed: 20261027, numRuns: 200 },
    );
  });

  it('uses a complete read after all commits as an independent visibility oracle', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer(), { minLength: 1, maxLength: 100 }),
        (priorities) => {
          const server = new SequenceVisibilityModel();
          const transactions = priorities.map((priority, index) => ({
            priority,
            transaction: server.begin(`record-${index}`),
          }));
          transactions.sort((a, b) => a.priority - b.priority);
          for (const { transaction } of transactions) server.commit(transaction);

          expect(server.pull(0, 0)).toEqual(
            priorities.map((_, index) => ({ id: `record-${index}`, sequence: index + 1 })),
          );
        },
      ),
      { seed: 20261028, numRuns: 200 },
    );
  });
});
