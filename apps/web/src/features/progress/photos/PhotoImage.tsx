import type { ProgressPhoto } from "@sinew/domain";
import { useState } from "react";
import { Icon } from "../../../icons/Icon";
import { useOwnPhotoUrl } from "../../foods/photo/FoodThumb";
import styles from "./Photos.module.css";

export interface PhotoImageProps {
  readonly photo: ProgressPhoto;
  /** Spoken description of the picture. */
  readonly alt: string;
  /** Said in the placeholder when the picture cannot be had now (not on this device and no connection). */
  readonly unavailable: string;
}

/**
 * A progress thumbnail from this device, or fetched once from the private folder. The box keeps its proportions whether the
 * picture has arrived or not (no layout shift); a broken picture falls back to the placeholder.
 */
export function PhotoImage({ photo, alt, unavailable }: PhotoImageProps) {
  const url = useOwnPhotoUrl({ source: "own", path: photo.path, bytes: photo.bytes, updatedAt: photo.updatedAt });
  const [broken, setBroken] = useState<string | null>(null);
  const shown = url !== null && url !== broken;
  return (
    <span className={styles["image"]} data-state={shown ? "image" : "placeholder"}>
      {shown ? (
        <img src={url} alt={alt} loading="lazy" decoding="async" onError={() => setBroken(url)} />
      ) : (
        <>
          <Icon name="camera" />
          <span className={styles["unavailable"]}>{unavailable}</span>
        </>
      )}
    </span>
  );
}
