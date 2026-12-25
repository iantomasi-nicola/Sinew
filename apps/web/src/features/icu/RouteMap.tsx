import type { Series } from "@sinew/domain";
import { useMemo } from "react";
import { useCatalog } from "../../i18n/catalog";
import { CONNECTED_MESSAGES } from "./connected-messages";
import styles from "./Connected.module.css";
import { routePath, routeShape } from "./route";

const SIZE = 300;
const PAD = 18;
const MARK = 7;
const MIN = 120;

/** The track of a session as a plain SVG drawing: no map, no tiles, no request. The coordinates only live in memory. */
export function RouteMap({ latitude, longitude }: { readonly latitude: Series; readonly longitude: Series }) {
  const c = useCatalog(CONNECTED_MESSAGES);
  const shape = useMemo(() => routeShape(latitude, longitude, { width: SIZE, height: SIZE, pad: PAD }), [latitude, longitude]);
  if (shape === null || shape.start === null || shape.end === null) return null;
  const [sx, sy] = shape.start;
  const [ex, ey] = shape.end;
  // Crop the picture to the track (a long thin run is not drawn in a square of empty space).
  const points = shape.lines.flat();
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const minX = xs.reduce((a, b) => (b < a ? b : a)) - PAD;
  const minY = ys.reduce((a, b) => (b < a ? b : a)) - PAD;
  const rawW = xs.reduce((a, b) => (b > a ? b : a)) + PAD - minX;
  const rawH = ys.reduce((a, b) => (b > a ? b : a)) + PAD - minY;
  // A straight track would be a sliver: never narrower or lower than MIN.
  const w = rawW < MIN ? MIN : rawW;
  const h = rawH < MIN ? MIN : rawH;
  const x0 = minX - (w - rawW) / 2;
  const y0 = minY - (h - rawH) / 2;
  return (
    <figure className={styles["map"]}>
      <figcaption className={styles["caption"]}>
        <span>{c("ad.map.title")}</span>
      </figcaption>
      <div className={styles["mapBox"]}>
      <svg className={styles["mapSvg"]} viewBox={`${x0.toFixed(1)} ${y0.toFixed(1)} ${w.toFixed(1)} ${h.toFixed(1)}`} role="img" aria-label={c("ad.map.label")}>
        <path className={styles["track"]} d={routePath(shape)} />
        <circle className={styles["startDot"]} cx={sx} cy={sy} r={MARK} />
        <rect className={styles["endMark"]} x={ex - MARK} y={ey - MARK} width={2 * MARK} height={2 * MARK} />
      </svg>
      </div>
      <p className={styles["legend"]}>
        <span><span className={styles["startGlyph"]} aria-hidden="true">●</span> {c("ad.map.start")}</span>
        <span><span className={styles["endGlyph"]} aria-hidden="true">■</span> {c("ad.map.end")}</span>
      </p>
      <p className={styles["note"]}>{c("ad.map.note")}</p>
    </figure>
  );
}
