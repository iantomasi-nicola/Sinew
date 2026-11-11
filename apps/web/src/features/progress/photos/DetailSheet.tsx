import type { ProgressPhoto } from "@sinew/domain";
import { ActionBar, ConfirmAction, Sheet } from "@sinew/ui";
import { useNavigate } from "react-router";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { fill, formatDay } from "../../checkin/format";
import { PHOTOS_PATH } from "./group";
import { PHOTOS_MESSAGES } from "./messages";
import { PhotoImage } from "./PhotoImage";
import styles from "./Photos.module.css";

/** One photo opened large (`?photo=<id>`), with the way to delete it (two steps; «Undo» follows on the screen below). */
export function DetailSheet({ photo, onDelete }: { readonly photo: ProgressPhoto; readonly onDelete: () => void }) {
  const t = useCatalog(PHOTOS_MESSAGES);
  const { locale } = useLocale();
  const navigate = useNavigate();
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
    </Sheet>
  );
}
