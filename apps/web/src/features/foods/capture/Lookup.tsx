import { ActionBar, Button, buttonClassName, EmptyState } from "@sinew/ui";
import { useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { useCatalog } from "../../../i18n/catalog";
import { AI_KEYS_PATH } from "../../ai/keys-paths";
import { useOffProduct } from "../off/hooks";
import styles from "./Capture.module.css";
import { CAPTURE_MESSAGES } from "./messages";
import type { CaptureEntry } from "./nav";

export interface LookupProps {
  readonly code: string;
  readonly entry: CaptureEntry;
  /** What the AI can do next: read the photos already taken, or ask for the photos of the label first. */
  readonly next: "read-photos" | "take-photos";
  /** There is no AI key: reading the photos then needs the one in Settings. */
  readonly noKey: boolean;
  readonly onAi: () => void;
  /** Back to the camera and the photos, keeping the code. */
  readonly onPhotos: () => void;
  /** Forget this code and look again. */
  readonly onAgain: () => void;
}

/**
 * A valid code was read (live or in a photo): Open Food Facts is asked. A product found opens its import preview; one not
 * found (or not reachable) puts the next step one tap away: read the label with the AI, take the photos for it, or keep
 * just the code.
 */
export function Lookup({ code, entry, next, noKey, onAi, onPhotos, onAgain }: LookupProps) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const { state, retry } = useOffProduct(code);
  const navigate = useNavigate();
  const found = state.status === "ready";

  useEffect(() => {
    if (found) void navigate(`/foods/off/${code}`, { replace: true, state: { scanned: entry } });
  }, [found, code, entry, navigate]);

  if (state.status === "failed") {
    const missing = state.error.kind === "not-found";
    const withCode = { ...entry.form, barcode: code };
    return (
      <EmptyState
        title={missing ? t("lookup.notFoundTitle") : t("lookup.offlineTitle")}
        action={
          <ActionBar
            primary={
              noKey ? (
                <Link to={AI_KEYS_PATH} className={buttonClassName("filled")}>
                  {t("photo.noKeyLink")}
                </Link>
              ) : next === "read-photos" ? (
                <Button onClick={onAi}>{t("lookup.readLabel")}</Button>
              ) : (
                <Button onClick={onPhotos}>{t("lookup.photo")}</Button>
              )
            }
            secondary={
              <>
                <Button variant="tonal" onClick={() => void navigate(entry.from, { state: { applied: { form: withCode, via: "scan", changed: 1, conflicts: 0 } } })}>
                  {t("lookup.codeOnly")}
                </Button>
                {!missing && (
                  <Button variant="tonal" onClick={retry}>
                    {t("lookup.retry")}
                  </Button>
                )}
              </>
            }
            tertiary={
              <Button variant="text" onClick={onAgain}>
                {t("lookup.again")}
              </Button>
            }
          />
        }
      >
        {(missing ? (next === "read-photos" ? t("lookup.notFoundBodyPhotos") : t("lookup.notFoundBody")) : t("lookup.offlineBody")).replace("{code}", code)}
      </EmptyState>
    );
  }
  return (
    <p className={styles["note"]} role="status">
      {t("lookup.loading").replace("{code}", code)}
    </p>
  );
}
