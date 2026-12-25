import { err, ok, type Result, type Series } from "@sinew/domain";
import { z } from "zod";

/*
  The answer of GET /activity/{id}/streams.json: a list of `{ type, data: [numbers] }`. It is validated item by item: a stream
  that is not a list of numbers (or null for a gap) is dropped, the others are kept; an answer that is not a list at all is
  refused. Nothing here is stored.
*/

export const STREAM_KEYS = ["time", "distance", "heartrate", "speed", "altitude", "cadence", "watts"] as const;
export type StreamKey = (typeof STREAM_KEYS)[number];
export type ParsedStreams = Readonly<Partial<Record<StreamKey, Series>>>;

const NAME_OF: Readonly<Record<string, StreamKey>> = { time: "time", distance: "distance", heartrate: "heartrate", velocity_smooth: "speed", altitude: "altitude", cadence: "cadence", watts: "watts" };

const MAX_POINTS = 100_000;
const Item = z.object({ type: z.string().max(40), data: z.array(z.number().finite().nullable()).max(MAX_POINTS) });

export function parseStreams(input: unknown): Result<ParsedStreams, string> {
  if (!Array.isArray(input)) return err("not a list of streams");
  const out: { -readonly [K in StreamKey]?: Series } = {};
  for (const raw of input as unknown[]) {
    const item = Item.safeParse(raw);
    if (!item.success) continue;
    const key = NAME_OF[item.data.type];
    if (key !== undefined && out[key] === undefined) out[key] = item.data.data;
  }
  return ok(out);
}
