import type { FoodPhotoInput } from "@sinew/domain";
import { useEffect, useState } from "react";
import { Icon } from "../../../icons/Icon";
import styles from "./Photo.module.css";
import { usePhotoService, usePhotoStatus } from "./PhotoScope";

/** The address of a photo of the athlete's own: from this device, or fetched once from the cloud. `null` while it is not available. */
export function useOwnPhotoUrl(photo: FoodPhotoInput | null): string | null {
  const service = usePhotoService();
  // A session restored after the screen opened, or photos that have just arrived, make a missing picture worth another try.
  const { signedIn, arrivals } = usePhotoStatus();
  const path = photo?.source === "own" ? photo.path : null;
  const updatedAt = photo?.source === "own" ? photo.updatedAt : 0;
  const wanted = path === null ? null : `${path}@${updatedAt}`;
  const [found, setFound] = useState<{ readonly wanted: string; readonly url: string } | null>(null);
  const url = found !== null && found.wanted === wanted ? found.url : null;
  const missing = url === null;
  useEffect(() => {
    if (path === null || wanted === null || service === null || !missing) return;
    let live = true;
    void service.resolve({ path, updatedAt }).then((address) => {
      if (live && address !== null) setFound({ wanted, url: address });
    });
    return () => {
      live = false;
    };
  }, [service, path, updatedAt, wanted, missing, signedIn, arrivals]);
  return url;
}

export interface FoodThumbProps {
  readonly photo: FoodPhotoInput | null;
  /** Spoken description; leave it out where the row already names the food and the picture is decoration. */
  readonly alt?: string;
  /** `row` fills the 40 px mark of a list row; `card` is the larger picture of an import's preview; `field` is the compact one of the editor's photo row. */
  readonly size?: "row" | "card" | "field";
}

/**
 * The picture of a food, or a placeholder. The box has a fixed size, so nothing moves when the picture arrives; the
 * image loads lazily and a broken address falls back to the placeholder.
 */
export function FoodThumb({ photo, alt = "", size = "row" }: FoodThumbProps) {
  const own = useOwnPhotoUrl(photo);
  const [broken, setBroken] = useState<string | null>(null);
  const url = photo === null ? null : photo.source === "open-food-facts" ? (size === "row" ? photo.url : (photo.largeUrl ?? photo.url)) : own;
  const shown = url !== null && url !== broken;
  return (
    <span className={size === "row" ? styles["thumb"] : `${styles["thumb"]} ${styles[size]}`} data-state={shown ? "image" : "placeholder"}>
      {shown ? <img src={url} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(url)} /> : <Icon name="food" />}
    </span>
  );
}
