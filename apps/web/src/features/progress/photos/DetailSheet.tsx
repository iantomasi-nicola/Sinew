import { PHOTO_VIEWS, type IsoDate, type PhotoView, type ProgressPhoto } from "@sinew/domain";
import { ActionBar, Button, ConfirmAction, DayStrip, SegmentedControl, Sheet } from "@sinew/ui";
import { useState } from "react";
import { useNavigate } from "react-router";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { fill, formatDay } from "../../checkin/format";
import { PHOTO_MESSAGES } from "../../foods/photo/messages";
import { useMealFormat } from "../../mealplan/format";
import { MEALPLAN_CORE } from "../../mealplan/messages-core";
import { usePhotoPlace } from "../../foods/photo/PhotoScope";
import { PHOTOS_PATH } from "./group";
import { PHOTOS_MESSAGES } from "./messages";
import { PhotoImage } from "./PhotoImage";
import styles from "./Photos.module.css";

/** One photo opened large (`?photo=<id>`), with the way to delete it (two steps; «Undo» follows on the screen below). */
export function DetailSheet({ photo, today, onDelete, onMove }: { readonly photo: ProgressPhoto; readonly today: IsoDate; readonly onDelete: () => void; readonly onMove: (to: { readonly day: IsoDate; readonly view: PhotoView }) => Promise<void> }) {
  const t = useCatalog(PHOTOS_MESSAGES);
  const tPhoto = useCatalog(PHOTO_MESSAGES);
  const place = usePhotoPlace(photo.path);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const { dayStrip } = useMealFormat(MEALPLAN_CORE);
  const [newDay, setNewDay] = useState<IsoDate>(photo.day);
  const [newView, setNewView] = useState<PhotoView>(photo.view);
  const [busy, setBusy] = useState(false);
  const changed = newDay !== photo.day || newView !== photo.view;
  const day = formatDay(photo.day, locale);
  const view = t(`photos.view.${photo.view}`);
  return (
    <Sheet
      title={day}
      subtitle={view}
      closeLabel={t("photos.detail.close")}
      onClose={() => void navigate(PHOTOS_PATH, { replace: true })}
      actions={
        <ActionBar
          label={t("photos.delete")}
          destructive={
            <ConfirmAction label={t("photos.delete")} prompt={fill(t("photos.delete.prompt"), { day })} confirmLabel={t("photos.delete.confirm")} cancelLabel={t("photos.delete.cancel")} onConfirm={onDelete} />
          }
        />
      }
    >
      <div className={styles["large"]}>
        <PhotoImage photo={photo} alt={fill(t("photos.alt"), { view, day })} unavailable={t("photos.unavailable")} />
      </div>
      <div className={styles["form"]}>
        <SegmentedControl label={t("photos.sheet.view")} layout="fill" value={newView} options={PHOTO_VIEWS.filter((v) => v !== "other" || photo.view === "other").map((v) => ({ value: v, label: t(`photos.view.${v}`) }))} onChange={setNewView} />
        <DayStrip format={dayStrip} label={t("photos.sheet.day")} anchor={today} value={newDay} max={today} onChange={setNewDay} />
        {changed && (
          <Button
            variant="tonal"
            busy={busy}
            onClick={() => {
              setBusy(true);
              void onMove({ day: newDay, view: newView }).finally(() => setBusy(false));
            }}
          >
            {t("photos.detail.save")}
          </Button>
        )}
      </div>
      {place !== "unknown" && (
        <p className={styles["place"]} role="status">
          {tPhoto(`photo.place.${place}`)}
        </p>
      )}
    </Sheet>
  );
}
