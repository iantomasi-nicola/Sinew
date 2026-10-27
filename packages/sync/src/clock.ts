import { compareHlc, HlcClock, type Clock } from "@sinew/data";

/** Node ids as the server accepts them inside a stamp. */
const NODE_PATTERN = /^[0-9a-z-]{1,64}$/;

/** Physical part (epoch ms) of a well-formed stamp. */
export const wallOf = (hlc: string): number => Number(hlc.slice(0, 15));

/** The fixed-width stamp `wall(15):counter(6):node` of ADR 0002. */
export const stampAt = (wall: number, counter: number, node: string): string =>
  `${String(wall).padStart(15, "0")}:${String(counter).padStart(6, "0")}:${node}`;

const maxStamp = (a: string, b: string): string => (compareHlc(a, b) >= 0 ? a : b);

/**
 * The device clock of the sync engine: the HLC of @sinew/data (composed, not
 * rewritten) driven by device time corrected with the server's `serverTime`,
 * plus what a rewind after a `rejected-future` needs to stay safe.
 *
 * It is the `Clock` of the app's `DataContext`, so every local write is
 * stamped with corrected time.
 */
export class SyncClock implements Clock {
  private offsetMs = 0;
  private inner: HlcClock;
  /** Highest stamp the server confirmed as stored (acknowledged or pulled); never rewound below. */
  private floor: string;
  /** Stamps issued by this process whose fate the server may not have reported. */
  private issued: string[] = [];

  /**
   * `rawNow`: device time in epoch ms. `priorBound`: the highest stamp in the
   * archive when the app started, an upper bound for every stamp an earlier
   * process issued (the archive keeps the newest version per key).
   */
  constructor(
    readonly node: string,
    private readonly rawNow: () => number,
    private readonly priorBound: string | null,
  ) {
    if (!NODE_PATTERN.test(node)) throw new RangeError(`node id must match ${NODE_PATTERN.source}: ${node}`);
    this.inner = new HlcClock(node, () => this.now());
    this.floor = stampAt(0, 0, node);
    if (priorBound !== null) this.inner.observe(priorBound);
  }

  /** Device time corrected by the last known offset from server time (epoch ms). */
  now(): number {
    return this.rawNow() + this.offsetMs;
  }

  tick(): string {
    const stamp = this.inner.tick();
    this.issued.push(stamp);
    return stamp;
  }

  observe(remote: string): void {
    this.inner.observe(remote);
  }

  /** Every server reply carries its time: later stamps follow server time, whatever the device clock says. */
  correctOffset(serverTime: number): void {
    this.offsetMs = serverTime - this.rawNow();
    this.issued = this.issued.filter((h) => compareHlc(h, this.floor) > 0);
  }

  /** The server stored `hlc` (applied, duplicate, a winner or a pulled row). */
  confirm(hlc: string): void {
    this.floor = maxStamp(this.floor, hlc);
  }

  /**
   * After a `rejected-future`, move the clock back so new stamps fall inside
   * the server window, but never below a stamp the server may hold: what it
   * confirmed, its own time, and every stamp issued inside the window (it may
   * be stored with its acknowledgement lost). A stamp beyond the window was
   * certainly refused. Stamps of an earlier process are not known one by one:
   * the archive maximum bounds them, capped at the window (ADR 0002 [R1]).
   */
  rewind(serverTime: number, maxFutureSkewMs: number): void {
    // The new stamps must follow server time, or they would be refused again.
    this.correctOffset(serverTime);
    const acceptable = serverTime + maxFutureSkewMs;
    this.issued = this.issued.filter((h) => wallOf(h) <= acceptable && compareHlc(h, this.floor) > 0);
    let target = maxStamp(this.floor, stampAt(serverTime, 0, this.node));
    for (const h of this.issued) target = maxStamp(target, h);
    if (this.priorBound !== null) {
      target = maxStamp(target, wallOf(this.priorBound) <= acceptable ? this.priorBound : stampAt(acceptable, 0, this.node));
    }
    // A fresh HLC that has seen only `target`: the next tick is just above it.
    this.inner = new HlcClock(this.node, () => this.now());
    this.inner.observe(target);
  }
}
