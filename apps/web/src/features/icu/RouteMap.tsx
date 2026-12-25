import type { Series } from "@sinew/domain";
import { useMemo } from "react";
import { useCatalog } from "../../i18n/catalog";
import { CONNECTED_MESSAGES } from "./connected-messages";
import styles from "./Connected.module.css";
import { routePath, routeShape } from "./route";

const SIZE = 300;
const PAD = 18;
const MARK = 7;

/** The track of a session as a plain SVG drawing: no map, no tiles, no request. The coordinates only live in memory. */
export function RouteMap({ latitude, longitude }: { readonly latitude: Series; readonly longitude: Series }) {
  const c = useCatalog(CONNECTED_MESSAGES);
  const shape = useMemo(() => routeShape(latitude, longitude, { width: SIZE, height: SIZE, pad: PAD }), [latitude, longitude]);
  if (shape === null || shape.start === null || shape.end === null) return null;
  const [sx, sy] = shape.start;
  const [ex, ey] = shape.end;
  return (
    <figure className={styles["map"]}>
      <figcaption className={styles["caption"]}>
        <span>{c("ad.map.title")}</span>
      </figcaption>
      <svg className={styles["mapSvg"]} viewBox={`0 0 ${String(SIZE)} ${String(SIZE)}`} role="img" aria-label={c("ad.map.label")}>
        <path className={styles["track"]} d={routePath(shape)} />
        <circle className={styles["startDot"]} cx={sx} cy={sy} r={MARK} />
        <rect className={styles["endMark"]} x={ex - MARK} y={ey - MARK} width={2 * MARK} height={2 * MARK} />
      </svg>
      <p className={styles["legend"]}>
        <span>● {c("ad.map.start")}</span>
        <span>■ {c("ad.map.end")}</span>
      </p>
      <p className={styles["note"]}>{c("ad.map.note")}</p>
    </figure>
  );
}
