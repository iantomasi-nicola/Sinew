import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { Button } from "@sinew/ui";
import { useCatalog } from "../../../i18n/catalog";
import type { FoodForm } from "../lib/food-form";
import styles from "../Foods.module.css";
import { useCaptureEnv } from "./env";
import { CAPTURE_MESSAGES } from "./messages";
import { AI_FILL_HASH } from "../aifill/nav";
import { PHOTO_PATH, type Applied, type CaptureEntry } from "./nav";

export interface CaptureLinks {
  /** Opens the photo screen (camera, gallery, bar code, label) with the form as it is now. */
  readonly photo: () => void;
  /** Opens the photo screen already on the label (from the values panel): the AI reads the table and the review comes back here. */
  readonly labelPhoto: () => void;
  /** Opens the «Fill in with AI» sheet over the editor (an address of its own: Back closes it). */
  readonly aiFill: () => void;
  /** Shows the message about what the AI sheet just applied (scan and photo bring theirs through the address). */
  readonly showApplied: (applied: Applied) => void;
  /** A scan or a photo just gave its result to this form (the «restored draft» message would then be misleading). */
  readonly justApplied: boolean;
  /** What to show above the form: what the last capture changed, and photos waiting to be sent. */
  readonly notices: ReactNode;
}

/**
 * The editor's side of the photo screen: its button, the message about what a capture just did, and the
 * reminder of photos kept for an offline moment. The form travels with the buttons (router state) so the capture knows
 * what is already filled in, and comes back through `applied` (read by the editor before it opens).
 */
export function useCapture({ routeKey, id, form, applied }: { readonly routeKey: string; readonly id: string | null; readonly form: FoodForm; readonly applied: Applied | null }): CaptureLinks {
  const t = useCatalog(CAPTURE_MESSAGES);
  const navigate = useNavigate();
  const env = useCaptureEnv();
  const [shown, setShown] = useState(applied);
  const [waiting, setWaiting] = useState(false);
  // Photos wait for a connection; the editor says when it is back (nothing is sent from here: the photo screen sends).
  const [online, setOnline] = useState(() => env.isOnline());
  useEffect(() => env.onOnline(() => setOnline(true)), [env]);
  const entry: CaptureEntry = { from: routeKey, id, form };

  // The result has been handed to the form: take it out of the address, so a reload does not apply it again.
  useEffect(() => {
    if (applied !== null) void navigate(routeKey, { replace: true, state: null });
  }, [applied, navigate, routeKey]);

  useEffect(() => {
    let alive = true;
    void env.pending.load(routeKey).then((kept) => {
      if (alive) setWaiting(kept.length > 0);
    });
    return () => {
      alive = false;
    };
  }, [env, routeKey]);

  const notices = (
    <>
      {shown !== null && (
        <div className={styles["notice"]} role="status">
          <div className={styles["noticeText"]}>
            {shown.via === "scan" ? (
              <p className={styles["plain"]}>{t("applied.scan").replace("{code}", shown.form.barcode)}</p>
            ) : shown.via === "ai" ? (
              <>
                <p className={styles["plain"]}>{shown.changed > 0 ? t("applied.ai").replace("{n}", String(shown.changed)) : t("applied.photoNone")}</p>
                {shown.conflicts > 0 && <p className={styles["plain"]}>{t("applied.conflicts").replace("{n}", String(shown.conflicts))}</p>}
              </>
            ) : (
              <>
                <p className={styles["plain"]}>{shown.changed > 0 ? t("applied.photo").replace("{n}", String(shown.changed)) : t("applied.photoNone")}</p>
                {shown.conflicts > 0 && <p className={styles["plain"]}>{t("applied.conflicts").replace("{n}", String(shown.conflicts))}</p>}
              </>
            )}
          </div>
        </div>
      )}
      {waiting && (
        <div className={`${styles["notice"]} ${styles["warning"]}`} role="status">
          <p className={`${styles["plain"]} ${styles["noticeText"]}`}>{t(online ? "photo.pendingOnline" : "photo.pendingBanner")}</p>
          <Button variant="tonal" onClick={() => void navigate(PHOTO_PATH, { state: { entry } })}>
            {t(online ? "photo.pendingSend" : "photo.pendingOpen")}
          </Button>
        </div>
      )}
    </>
  );

  return {
    photo: () => void navigate(PHOTO_PATH, { state: { entry } }),
    labelPhoto: () => void navigate(PHOTO_PATH, { state: { entry, mode: "label" } }),
    aiFill: () => void navigate(`${routeKey}${AI_FILL_HASH}`),
    showApplied: setShown,
    justApplied: shown !== null,
    notices,
  };
}
