import type { IsoDate, PhotoView, ProgressPhoto } from "@sinew/domain";
import { Button, buttonClassName, Callout, Card, EmptyState, ErrorState, PageHeader, SegmentedControl, Select, Skeleton, Snackbar } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCollection } from "../../../data/useCollection";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { fill, formatDay, formatShortDay, todayIso } from "../../checkin/format";
import { PhotoCloudNotice } from "../../foods/photo/PhotoCloudNotice";
import { PhotoScope, usePhotoService } from "../../foods/photo/PhotoScope";
import { AddSheet } from "./AddSheet";
import { DetailSheet } from "./DetailSheet";
import { defaultPair, daysBetween, groupByMonth, PHOTOS_PATH, PROGRESS_PHOTOS, readPhotos, type Pair } from "./group";
import { PHOTOS_MESSAGES } from "./messages";
import { Overlay } from "./Overlay";
import { PhotoImage } from "./PhotoImage";
import { deletePhoto, movePhoto, restorePhoto, undoAdd, undoMove, type Added } from "./actions";
import styles from "./Photos.module.css";
import { dateTimeFormat } from "../../../i18n/intl";

/**
 * `/progress/photos` — progress photos: a comparison of two dates side by side, then the thumbnails by month. The picture
 * is a thumbnail kept on this device and in the person's private folder; the record holds only its description.
 * `?sheet=add` is the sheet to add one, `?photo=<id>` the one picture opened large; `?a=` and `?b=` are the two compared.
 */
export function Photos() {
  const t = useCatalog(PHOTOS_MESSAGES);
  return (
    <>
      <PageHeader
        back={<BackLink to="/progress">{t("photos.back")}</BackLink>}
        title={t("photos.title")}
        subtitle={t("photos.lead")}
        action={
          <Link className={buttonClassName("filled")} to={`${PHOTOS_PATH}?sheet=add`}>
            {t("photos.add")}
          </Link>
        }
      />
      <WithRuntime>
        {(runtime) => (
          <PhotoScope runtime={runtime}>
            <PhotosData runtime={runtime} />
          </PhotoScope>
        )}
      </WithRuntime>
    </>
  );
}

function PhotosData({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(PHOTOS_MESSAGES);
  const state = useCollection(runtime, PROGRESS_PHOTOS);
  const read = useMemo(() => (state.status === "ready" ? readPhotos(state.records) : null), [state]);
  if (state.status === "failed") return <ErrorState retry title={t("photos.failed")}>{t("photos.failedBody")}</ErrorState>;
  if (read === null) return <Skeleton height="12rem" />;
  return <PhotosView runtime={runtime} photos={read.photos} rejected={read.rejected} />;
}

function PhotosView({ runtime, photos, rejected }: { readonly runtime: AppRuntime; readonly photos: readonly ProgressPhoto[]; readonly rejected: number }) {
  const t = useCatalog(PHOTOS_MESSAGES);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const service = usePhotoService();
  /** What the snackbar says, and how to take it back (every write has its Undo). */
  const [notice, setNotice] = useState<{ readonly text: string; readonly undo?: () => Promise<boolean> } | null>(null);
  const [undoFailed, setUndoFailed] = useState(false);
  const [mode, setMode] = useState<"side" | "overlay">("side");
  const groups = useMemo(() => groupByMonth(photos), [photos]);
  const monthName = useMemo(() => dateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }), [locale]);
  const viewName = (view: PhotoView): string => t(`photos.view.${view}`);
  const open = params.get("photo");
  const opened = open === null ? undefined : photos.find((p) => p.id === open);
  const today = todayIso(runtime.data.ctx.now());

  const find = (id: string | null): ProgressPhoto | undefined => (id === null ? undefined : photos.find((p) => p.id === id));
  const fallback = useMemo(() => defaultPair(photos), [photos]);
  const a = find(params.get("a")) ?? fallback?.before;
  const b = find(params.get("b")) ?? fallback?.after;
  const pair: Pair | null = a !== undefined && b !== undefined ? { before: a, after: b } : null;
  const choose = (side: "a" | "b", id: string): void => {
    const next = new URLSearchParams(params);
    next.set("a", pair?.before.id ?? id);
    next.set("b", pair?.after.id ?? id);
    next.set(side, id);
    next.delete("photo");
    next.delete("sheet");
    void navigate(`${PHOTOS_PATH}?${next.toString()}`, { replace: true });
  };

  async function remove(photo: ProgressPhoto): Promise<void> {
    const gone = await deletePhoto(runtime, service, photo);
    void navigate(PHOTOS_PATH, { replace: true });
    setUndoFailed(false);
    setNotice(gone === "failed" ? { text: t("photos.sheet.writeFailed") } : { text: t("photos.deleted"), undo: () => restorePhoto(runtime, gone) });
  }

  async function move(photo: ProgressPhoto, to: { readonly day: IsoDate; readonly view: PhotoView }): Promise<void> {
    const moved = await movePhoto(runtime, service, photo, to, photos);
    void navigate(PHOTOS_PATH, { replace: true });
    setUndoFailed(false);
    setNotice(!moved.ok ? { text: t("photos.sheet.writeFailed") } : { text: moved.value.replaced.length > 0 ? t("photos.movedReplaced") : t("photos.moved"), undo: () => undoMove(runtime, moved.value) });
  }

  async function undo(action: () => Promise<boolean>): Promise<void> {
    if (await action()) setNotice(null);
    else setUndoFailed(true);
  }

  const added = (made: Added): void => {
    setUndoFailed(false);
    setNotice({ text: made.replaced.length > 0 ? t("photos.savedReplaced") : t("photos.saved"), undo: () => undoAdd(runtime, service, made) });
  };

  return (
    <>
      <Callout>{t("photos.privacy")}</Callout>
      {rejected > 0 && <p className={styles["small"]}>{fill(t("photos.rejected"), { count: rejected })}</p>}
      <PhotoCloudNotice />
      {photos.length === 0 ? (
        <EmptyState title={t("photos.empty")}>{t("photos.emptyBody")}</EmptyState>
      ) : (
        <>
          <Card>
            <h2 className={styles["heading"]}>{t("photos.compare")}</h2>
            {pair === null ? (
              <p className={styles["small"]}>{t("photos.compare.need")}</p>
            ) : (
              <>
                <div className={styles["pickers"]}>
                  <Picker label={t("photos.compare.before")} value={pair.before.id} photos={photos} onChange={(id) => choose("a", id)} describe={(p) => fill(t("photos.compare.choice"), { day: formatShortDay(p.day, locale), view: viewName(p.view) })} />
                  <Picker label={t("photos.compare.after")} value={pair.after.id} photos={photos} onChange={(id) => choose("b", id)} describe={(p) => fill(t("photos.compare.choice"), { day: formatShortDay(p.day, locale), view: viewName(p.view) })} />
                </div>
                <SegmentedControl
                  label={t("photos.overlay.mode")}
                  layout="fill"
                  value={mode}
                  options={[
                    { value: "side", label: t("photos.overlay.sideBySide") },
                    { value: "overlay", label: t("photos.overlay.overlaid") },
                  ]}
                  onChange={setMode}
                />
                {mode === "overlay" ? (
                  <Overlay before={pair.before} after={pair.after} alt={(p) => fill(t("photos.alt"), { view: viewName(p.view), day: formatDay(p.day, locale) })} />
                ) : (
                  <div className={styles["pair"]} data-testid="compare">
                    {[pair.before, pair.after].map((p, i) => (
                      <figure key={`${i}-${p.id}`} className={styles["figure"]}>
                        <PhotoImage photo={p} alt={fill(t("photos.alt"), { view: viewName(p.view), day: formatDay(p.day, locale) })} unavailable={t("photos.unavailable")} />
                        <figcaption>{formatDay(p.day, locale)}</figcaption>
                      </figure>
                    ))}
                  </div>
                )}
                <p className={styles["small"]}>{pair.before.id === pair.after.id ? t("photos.compare.same") : fill(t("photos.compare.gap"), { n: Math.abs(daysBetween(pair.before.day, pair.after.day)) })}</p>
              </>
            )}
          </Card>
          {groups.map((group) => (
            <section key={group.month} className={styles["month"]} aria-labelledby={`month-${group.month}`}>
              <h2 id={`month-${group.month}`} className={styles["heading"]}>
                {monthName.format(new Date(Date.UTC(Number(group.month.slice(0, 4)), Number(group.month.slice(5, 7)) - 1, 1)))}
                <span className={styles["count"]}> · {fill(t("photos.count"), { n: group.photos.length })}</span>
              </h2>
              <ul className={styles["grid"]}>
                {group.photos.map((p) => (
                  <li key={p.id}>
                    <Link className={styles["tile"]} to={`${PHOTOS_PATH}?photo=${encodeURIComponent(p.id)}`}>
                      <PhotoImage photo={p} alt="" unavailable={t("photos.unavailable")} />
                      <span className={styles["caption"]}>
                        {formatDay(p.day, locale)}
                        <span className={styles["view"]}>{viewName(p.view)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </>
      )}
      {params.get("sheet") === "add" && <AddSheet runtime={runtime} today={today} photos={photos} onSaved={added} />}
      {opened !== undefined && <DetailSheet photo={opened} today={today} onDelete={() => remove(opened)} onMove={(to) => move(opened, to)} />}
      {notice !== null && (
        <Snackbar
          action={
            <>
              {notice.undo !== undefined && (
                <Button variant="text" onClick={() => void undo(notice.undo as () => Promise<boolean>)}>
                  {t("photos.undo")}
                </Button>
              )}
              <Button variant="text" onClick={() => setNotice(null)}>
                {t("photos.dismiss")}
              </Button>
            </>
          }
        >
          {notice.text}
          {undoFailed && ` · ${t("photos.undoFailed")}`}
        </Snackbar>
      )}
    </>
  );
}

function Picker({ label, value, photos, onChange, describe }: { readonly label: string; readonly value: string; readonly photos: readonly ProgressPhoto[]; readonly onChange: (id: string) => void; readonly describe: (photo: ProgressPhoto) => string }) {
  return (
    <label className={styles["pickerRow"]}>
      {label}
      <Select value={value} onChange={(event) => onChange(event.target.value)}>
        {photos.map((p) => (
          <option key={p.id} value={p.id}>
            {describe(p)}
          </option>
        ))}
      </Select>
    </label>
  );
}
