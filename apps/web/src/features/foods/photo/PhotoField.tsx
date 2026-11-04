import type { FoodPhotoInput } from "@sinew/domain";
import { Button, Card } from "@sinew/ui";
import { useEffect, useRef, useState } from "react";
import { useCatalog } from "../../../i18n/catalog";
import formStyles from "../Foods.module.css";
import { FoodThumb } from "./FoodThumb";
import { PHOTO_MESSAGES } from "./messages";
import styles from "./Photo.module.css";
import { thumbnailFromFile } from "./resize";

/** What the person did with the photo in this editing session. Nothing is stored until the food is saved. */
export type PhotoDraft =
  | Readonly<{ kind: "keep" }>
  | Readonly<{ kind: "own"; blob: Blob }>
  | Readonly<{ kind: "none" }>;

export const KEEP_PHOTO: PhotoDraft = { kind: "keep" };

export interface PhotoFieldProps {
  /** The photo the food has now (stored, or the one Open Food Facts gave to an import). */
  readonly current: FoodPhotoInput | null;
  readonly edit: PhotoDraft;
  readonly onEdit: (next: PhotoDraft) => void;
  /** The barcode of the food, to link the Open Food Facts page the picture comes from. */
  readonly barcode: string;
}

/** The photo of the food in its own screen: the picture, where it comes from, and the two things one can do (choose another, remove). */
export function PhotoField({ current, edit, onEdit, barcode }: PhotoFieldProps) {
  const t = useCatalog(PHOTO_MESSAGES);
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<"unreadable" | "too-big" | null>(null);
  const [busy, setBusy] = useState(false);
  const chosenUrl = useBlobUrl(edit.kind === "own" ? edit.blob : null);
  const hasPhoto = edit.kind === "own" || (edit.kind === "keep" && current !== null);

  async function choose(file: File | undefined): Promise<void> {
    if (file === undefined) return;
    setBusy(true);
    setProblem(null);
    const made = await thumbnailFromFile(file);
    setBusy(false);
    if (made.ok) onEdit({ kind: "own", blob: made.value });
    else setProblem(made.error);
  }

  const source = edit.kind === "keep" ? current?.source : edit.kind === "own" ? "own" : undefined;
  return (
    <Card className={formStyles["panel"]} aria-labelledby="food-photo">
      <div className={formStyles["panelHead"]}>
        <h2 id="food-photo" className={formStyles["sectionTitle"]}>
          {t("photo.title")}
        </h2>
      </div>
      <div className={styles["block"]}>
        {edit.kind === "own" && chosenUrl !== null ? (
          <span className={`${styles["thumb"]} ${styles["card"]}`} data-state="image">
            <img src={chosenUrl} alt="" />
          </span>
        ) : (
          <FoodThumb size="card" photo={edit.kind === "keep" ? current : null} />
        )}
        <div className={styles["blockText"]}>
          <p className={styles["small"]}>
            {source === "open-food-facts" ? (
              <>
                {t("photo.off")}
                {/^\d{8,14}$/.test(barcode) && (
                  <>
                    {" "}
                    <a href={`https://world.openfoodfacts.org/product/${barcode}`} target="_blank" rel="noopener noreferrer">
                      {t("photo.offLink")}
                    </a>
                  </>
                )}
              </>
            ) : source === "own" ? (
              t("photo.own")
            ) : (
              t("photo.none")
            )}
          </p>
          <div className={styles["actions"]}>
            <Button variant="tonal" busy={busy} onClick={() => input.current?.click()}>
              {hasPhoto ? t("photo.pickAgain") : t("photo.pickNew")}
            </Button>
            {hasPhoto && (
              <Button variant="text" onClick={() => onEdit({ kind: "none" })}>
                {t("photo.remove")}
              </Button>
            )}
          </div>
          <input
            ref={input}
            className={styles["fileInput"]}
            type="file"
            accept="image/*"
            tabIndex={-1}
            aria-hidden="true"
            data-testid="photo-file"
            onChange={(event) => {
              void choose(event.target.files?.[0]);
              event.target.value = "";
            }}
          />
          {problem !== null && (
            <p className={formStyles["fieldError"]} role="alert">
              {t(problem === "too-big" ? "photo.tooBig" : "photo.unreadable")}
            </p>
          )}
          <p className={styles["small"]}>{t("photo.hint")}</p>
        </div>
      </div>
    </Card>
  );
}

function useBlobUrl(blob: Blob | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (blob === null) {
      setUrl(null);
      return;
    }
    const made = URL.createObjectURL(blob);
    setUrl(made);
    return () => URL.revokeObjectURL(made);
  }, [blob]);
  return url;
}
