/**
 * Hybrid logical clock (Kulkarni et al., 2014). A timestamp orders events by
 * physical wall time, then by a logical counter, then by node id, so two
 * distinct writes never compare equal.
 */
export interface Hlc {
  readonly wall: number;
  readonly counter: number;
  readonly node: string;
}

const WALL_DIGITS = 15;
const COUNTER_DIGITS = 6;
const MAX_COUNTER = 10 ** COUNTER_DIGITS - 1;

export function compareHlc(a: Hlc, b: Hlc): number {
  if (a.wall !== b.wall) return a.wall < b.wall ? -1 : 1;
  if (a.counter !== b.counter) return a.counter < b.counter ? -1 : 1;
  if (a.node === b.node) return 0;
  return a.node < b.node ? -1 : 1;
}

export function maxHlc(a: Hlc, b: Hlc): Hlc {
  return compareHlc(a, b) >= 0 ? a : b;
}

/**
 * Fixed-width text form whose byte order equals `compareHlc` order, so the
 * server can compare clocks in SQL with plain text comparison.
 */
export function encodeHlc(h: Hlc): string {
  if (!Number.isSafeInteger(h.wall) || h.wall < 0 || h.wall >= 10 ** WALL_DIGITS) {
    throw new RangeError(`HLC wall out of range: ${h.wall}`);
  }
  if (!Number.isSafeInteger(h.counter) || h.counter < 0 || h.counter > MAX_COUNTER) {
    throw new RangeError(`HLC counter out of range: ${h.counter}`);
  }
  if (!/^[0-9a-z-]+$/.test(h.node)) {
    throw new RangeError(`HLC node id must match [0-9a-z-]+: ${h.node}`);
  }
  return `${String(h.wall).padStart(WALL_DIGITS, "0")}:${String(h.counter).padStart(COUNTER_DIGITS, "0")}:${h.node}`;
}

export class HlcClock {
  private last: Hlc;

  constructor(readonly node: string) {
    this.last = { wall: 0, counter: 0, node };
  }

  current(): Hlc {
    return this.last;
  }

  /** Stamp a local event. */
  tick(physical: number): Hlc {
    const wall = Math.max(this.last.wall, physical);
    const counter = wall === this.last.wall ? this.last.counter + 1 : 0;
    this.last = this.checked({ wall, counter, node: this.node });
    return this.last;
  }

  /** Merge a timestamp seen from elsewhere so later local events order after it. */
  observe(remote: Hlc, physical: number): void {
    const wall = Math.max(this.last.wall, remote.wall, physical);
    let counter: number;
    if (wall === this.last.wall && wall === remote.wall) {
      counter = Math.max(this.last.counter, remote.counter) + 1;
    } else if (wall === this.last.wall) {
      counter = this.last.counter + 1;
    } else if (wall === remote.wall) {
      counter = remote.counter + 1;
    } else {
      counter = 0;
    }
    this.last = this.checked({ wall, counter, node: this.node });
  }

  /**
   * Move the clock back to `floor` after the server rejected stamps from the
   * future. Only legal because rejected stamps were never stored anywhere.
   */
  rewindTo(floor: Hlc): void {
    this.last = { wall: floor.wall, counter: floor.counter, node: this.node };
  }

  /** A full counter rolls over to the next millisecond, which keeps the order strict. */
  private checked(h: Hlc): Hlc {
    return h.counter > MAX_COUNTER ? { wall: h.wall + 1, counter: 0, node: h.node } : h;
  }
}
