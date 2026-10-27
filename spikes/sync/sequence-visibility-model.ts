/**
 * Minimal model for R1, not a sync adapter or a PostgreSQL integration test.
 * Sequence allocation happens at begin; row visibility happens at commit.
 * Each transaction writes one synthetic, immutable row. No deletes or updates.
 */
type Row = Readonly<{ id: string; sequence: number }>;

export class SequenceVisibilityModel {
  private nextSequence = 1;
  private readonly pending = new Map<number, Row>();
  private readonly visible = new Map<number, Row>();

  begin(id: string): number {
    const sequence = this.nextSequence++;
    this.pending.set(sequence, { id, sequence });
    return sequence;
  }

  commit(transaction: number): void {
    const row = this.pending.get(transaction);
    if (row === undefined) throw new Error('Transaction is not pending');
    this.visible.set(transaction, row);
    this.pending.delete(transaction);
  }

  /** Models WHERE server_seq > cursor - overlap ORDER BY server_seq. */
  pull(cursor: number, overlap: number): readonly Row[] {
    return [...this.visible.values()]
      .filter((row) => row.sequence > cursor - overlap)
      .sort((a, b) => a.sequence - b.sequence);
  }
}
