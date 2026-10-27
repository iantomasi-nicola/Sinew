/**
 * Hybrid logical clock stamps in the wire form of ADR 0002:
 * `wall(15):counter(6):node`, fixed width, so plain text order is logical
 * order and the server can compare stamps in SQL.
 */
const WALL_DIGITS = 15;
const COUNTER_DIGITS = 6;
const MAX_WALL = 10 ** WALL_DIGITS - 1;
const MAX_COUNTER = 10 ** COUNTER_DIGITS - 1;

/** Same rule as `push_records` on the server: the node id is 1 to 64 characters. */
export const HLC_PATTERN = /^(\d{15}):(\d{6}):([0-9a-z-]{1,64})$/;

export interface HlcParts {
  readonly wall: number;
  readonly counter: number;
  readonly node: string;
}

/** Plain code-unit comparison: the stamps are ASCII, so this is the logical order. */
export function compareHlc(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Physical part (epoch ms) of a stamp already known to be well formed. */
export function hlcWall(hlc: string): number {
  return parse(hlc).wall;
}

function parse(hlc: string): HlcParts {
  const match = HLC_PATTERN.exec(hlc);
  if (match === null) throw new RangeError(`Not an HLC stamp: ${hlc}`);
  return { wall: Number(match[1]), counter: Number(match[2]), node: match[3] ?? "" };
}

/** The wire form of a stamp from its parts. Throws RangeError on a part out of range. */
export function formatHlc({ wall, counter, node }: HlcParts): string {
  if (!Number.isSafeInteger(wall) || wall < 0 || wall > MAX_WALL) throw new RangeError(`HLC wall out of range: ${wall}`);
  if (!/^[0-9a-z-]{1,64}$/.test(node)) throw new RangeError(`HLC node id must match [0-9a-z-]{1,64}: ${node}`);
  return `${String(wall).padStart(WALL_DIGITS, "0")}:${String(counter).padStart(COUNTER_DIGITS, "0")}:${node}`;
}

/** What the data layer needs from a clock; the sync engine (R4) supplies one that corrects for server time. */
export interface Clock {
  /** Stamp a local event; always greater than every stamp this clock has issued or observed. */
  tick(): string;
  /** Merge a stamp seen from elsewhere so later local events order after it. */
  observe(remote: string): void;
}

export class HlcClock implements Clock {
  private last: HlcParts;

  /** `physicalTime` (epoch ms) is injected: the core never reads the system clock. */
  constructor(
    private readonly node: string,
    private readonly physicalTime: () => number,
  ) {
    this.last = { wall: 0, counter: 0, node };
  }

  tick(): string {
    const wall = Math.max(this.last.wall, this.physicalTime());
    const counter = wall === this.last.wall ? this.last.counter + 1 : 0;
    return this.store({ wall, counter });
  }

  observe(remote: string): void {
    const seen = parse(remote);
    const wall = Math.max(this.last.wall, seen.wall, this.physicalTime());
    let counter = 0;
    if (wall === this.last.wall && wall === seen.wall) counter = Math.max(this.last.counter, seen.counter) + 1;
    else if (wall === this.last.wall) counter = this.last.counter + 1;
    else if (wall === seen.wall) counter = seen.counter + 1;
    this.store({ wall, counter });
  }

  /** A full counter rolls over to the next millisecond, which keeps the order strict. */
  private store({ wall, counter }: { wall: number; counter: number }): string {
    this.last = counter > MAX_COUNTER ? { wall: wall + 1, counter: 0, node: this.node } : { wall, counter, node: this.node };
    return formatHlc(this.last);
  }
}
