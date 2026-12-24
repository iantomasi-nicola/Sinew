import { useCatalog } from "../../../i18n/catalog";
import { PHOTO_MESSAGES } from "./messages";
import styles from "./Photo.module.css";
import { usePhotoStatus } from "./PhotoScope";

/** One line about the photos and the cloud, only when there is something to know: the most serious thing first, nothing when all is well. */
export function PhotoCloudNotice() {
  const t = useCatalog(PHOTO_MESSAGES);
  const { pending, noRoom, rejected, signedIn, room } = usePhotoStatus();
  if (!signedIn) return null;
  const text =
    noRoom > 0
      ? t("photo.noRoom").replace("{n}", String(noRoom))
      : rejected.length > 0
        ? t("photo.rejected")
        : pending > 0
          ? t("photo.pending").replace("{n}", String(pending))
          : room?.low === true
            ? t("photo.lowRoom")
            : null;
  if (text === null) return null;
  return (
    <p className={styles["cloud"]} role="status">
      {text}
    </p>
  );
}
