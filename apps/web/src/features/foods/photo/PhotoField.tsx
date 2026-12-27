import type { FoodPhotoInput } from "@sinew/domain";
import { Button, Card, Switch } from "@sinew/ui";
import { useEffect, useRef, useState } from "react";
import { useCatalog } from "../../../i18n/catalog";
import formStyles from "../Foods.module.css";
import { FoodThumb } from "./FoodThumb";
import { PHOTO_MESSAGES, type PhotoKey } from "./messages";
import styles from "./Photo.module.css";
import { NO_FRAME, thumbnailFromFile, type Frame } from "./resize";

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

/**
 * The photo of the food in its own panel: the picture at a fixed size on the left; on the right the title, what the picture
 * is (no photo, Open Food Facts with its credit, the person's own, waiting for the save, to be removed), ONE row of actions
 * (add or change, remove) and, under it, a quiet link to the product page.
 */
export function PhotoField({ current, edit, onEdit, barcode }: PhotoFieldProps) {
  const t = useCatalog(PHOTO_MESSAGES);
  const input = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<"unreadable" | "too-big" | null>(null);
  const [busy, setBusy] = useState(false);
  // The file just chosen stays in memory while the person frames it, so every change is made again from the original, not from a thumbnail.
  const [chosen, setChosen] = useState<{ readonly file: File; readonly frame: Frame } | null>(null);
  const chosenUrl = useBlobUrl(edit.kind === "own" ? edit.blob : null);
  const hasPhoto = edit.kind === "own" || (edit.kind === "keep" && current !== null);

  async function make(file: File, frame: Frame): Promise<void> {
    setBusy(true);
    setProblem(null);
    const made = await thumbnailFromFile(file, frame);
    setBusy(false);
    if (made.ok) {
      setChosen({ file, frame });
      onEdit({ kind: "own", blob: made.value });
    } else setProblem(made.error);
  }

  const framing = edit.kind === "own" ? chosen : null;

  const source = edit.kind === "keep" ? current?.source : edit.kind === "own" ? "own" : undefined;
  const status: PhotoKey =
    edit.kind === "own"
      ? "photo.willSave"
      : edit.kind === "none"
        ? current === null
          ? "photo.none"
          : "photo.willRemove"
        : source === "open-food-facts"
          ? "photo.off"
          : source === "own"
            ? "photo.own"
            : "photo.none";
  const offPage = source === "open-food-facts" && /^\d{8,14}$/.test(barcode);
  return (
    <Card className={`${formStyles["panel"]} ${formStyles["photoPanel"]}`} aria-labelledby="food-photo">
      <div className={styles["block"]}>
        <div className={styles["media"]}>
          {edit.kind === "own" && chosenUrl !== null ? (
            <span className={`${styles["thumb"]} ${styles["field"]}`} data-state="image">
              <img src={chosenUrl} alt="" />
            </span>
          ) : (
            <FoodThumb size="field" photo={edit.kind === "keep" ? current : null} />
          )}
        </div>
        <div className={styles["blockText"]}>
          <h2 id="food-photo" className={formStyles["sectionTitle"]}>
            {t("photo.title")}
          </h2>
          <p className={styles["small"]}>
            <span>{t(status)}</span>
            {status === "photo.none" && (
              <>
                . <span>{t("photo.invite")}</span>
              </>
            )}
          </p>
          {problem !== null && (
            <p className={formStyles["fieldError"]} role="alert">
              {t(problem === "too-big" ? "photo.tooBig" : "photo.unreadable")}
            </p>
          )}
          <div className={styles["actions"]}>
            <Button variant="text" busy={busy} onClick={() => input.current?.click()}>
              {hasPhoto ? t("photo.pickAgain") : t("photo.pickNew")}
            </Button>
            {hasPhoto && (
              <Button variant="text" aria-label={t("photo.remove")} onClick={() => onEdit({ kind: "none" })}>
                {t("photo.removeShort")}
              </Button>
            )}
          </div>
          {framing !== null && (
            <div className={styles["actions"]}>
              <Button variant="text" busy={busy} onClick={() => void make(framing.file, { ...framing.frame, turns: ((framing.frame.turns + 1) % 4) as Frame["turns"] })}>
                {t("photo.rotate")}
              </Button>
              <Switch checked={framing.frame.square} onChange={(square) => void make(framing.file, { ...framing.frame, square })}>
                {t("photo.square")}
              </Switch>
            </div>
          )}
          {offPage && (
            <a className={styles["pageLink"]} href={`https://world.openfoodfacts.org/product/${barcode}`} target="_blank" rel="noopener noreferrer">
              {t("photo.offLink")}
            </a>
          )}
        </div>
        <input
          ref={input}
          hidden
          type="file"
          accept="image/*"
          data-testid="photo-file"
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file !== undefined) void make(file, NO_FRAME);
            event.target.value = "";
          }}
        />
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
