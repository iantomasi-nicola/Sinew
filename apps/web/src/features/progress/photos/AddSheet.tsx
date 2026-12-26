import { PHOTO_VIEWS, type IsoDate, type PhotoView, type ProgressPhoto } from "@sinew/domain";
import { Button, DayStrip, SegmentedControl, Sheet } from "@sinew/ui";
import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { useMealFormat } from "../../mealplan/format";
import { MEALPLAN_CORE } from "../../mealplan/messages-core";
import { usePhotoService } from "../../foods/photo/PhotoScope";
import { addPhoto, pictureDay, type Added, type AddProblem } from "./actions";
import { PHOTOS_PATH } from "./group";
import { PHOTOS_MESSAGES } from "./messages";
import styles from "./Photos.module.css";

/**
 * The sheet to add a photo (`?sheet=add`): the view is chosen first, at the moment of the capture, then the camera or the
 * gallery. The chosen picture is reduced, saved and the sheet closes; nothing of the picture is kept anywhere else.
 */
export function AddSheet({ runtime, today, photos, onSaved }: { readonly runtime: AppRuntime; readonly today: IsoDate; readonly photos: readonly ProgressPhoto[]; readonly onSaved: (added: Added) => void }) {
  const t = useCatalog(PHOTOS_MESSAGES);
  const navigate = useNavigate();
  const service = usePhotoService();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<PhotoView>("front");
  const { dayStrip } = useMealFormat(MEALPLAN_CORE);
  const [day, setDay] = useState<IsoDate>(today);
  /** Until the person picks a day themselves, the day comes from the picture (its EXIF date, else the file's). */
  const [dayChosen, setDayChosen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<AddProblem | null>(null);
  const close = (): void => void navigate(PHOTOS_PATH, { replace: true });

  async function choose(file: File | undefined): Promise<void> {
    if (file === undefined) return;
    setBusy(true);
    setProblem(null);
    const taken = dayChosen ? day : await pictureDay(file, today);
    const made = await addPhoto(runtime, service, { file, day: taken, view, existing: photos });
    setBusy(false);
    if (made.ok) {
      onSaved(made.value);
      close();
    } else setProblem(made.error);
  }

  const onInput = (event: React.ChangeEvent<HTMLInputElement>): void => {
    void choose(event.target.files?.[0]);
    event.target.value = "";
  };

  return (
    <Sheet title={t("photos.sheet.title")} subtitle={t("photos.sheet.lead")} closeLabel={t("photos.sheet.close")} onClose={close}>
      <div className={styles["form"]}>
        <SegmentedControl
          label={t("photos.sheet.view")}
          layout="fill"
          value={view}
          options={PHOTO_VIEWS.filter((v) => v !== "other").map((v) => ({ value: v, label: t(`photos.view.${v}`) }))}
          onChange={setView}
        />
        <DayStrip format={dayStrip} label={t("photos.sheet.day")} anchor={today} value={day} max={today} onChange={(next) => { setDay(next); setDayChosen(true); }} />
        {!dayChosen && <p className={styles["small"]}>{t("photos.sheet.dayFromPicture")}</p>}
        <div className={styles["pickRow"]}>
          <Button variant="filled" busy={busy} onClick={() => camera.current?.click()}>
            {t("photos.sheet.take")}
          </Button>
          <Button variant="tonal" busy={busy} onClick={() => gallery.current?.click()}>
            {t("photos.sheet.gallery")}
          </Button>
        </div>
        {busy && (
          <p className={styles["small"]} role="status">
            {t("photos.sheet.saving")}
          </p>
        )}
        {(problem === "unreadable" || problem === "too-big" || problem === "write") && (
          <p className={styles["error"]} role="alert">
            {t(problem === "unreadable" ? "photos.sheet.unreadable" : problem === "too-big" ? "photos.sheet.tooBig" : "photos.sheet.writeFailed")}
          </p>
        )}
        <input ref={camera} hidden type="file" accept="image/*" capture="environment" data-testid="photo-camera" onChange={onInput} />
        <input ref={gallery} hidden type="file" accept="image/*" data-testid="photo-gallery" onChange={onInput} />
      </div>
    </Sheet>
  );
}
