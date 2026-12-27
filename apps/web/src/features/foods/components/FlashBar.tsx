import { Button, Snackbar } from "@sinew/ui";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { foodFromData } from "@sinew/data";
import { readFlash, restoreRecords, undoMerge, type Flash } from "../lib/flash";
import { pluralOf } from "../lib/numbers";
import { undoReread } from "../reference/reread";
import { usePhotoService } from "../photo/PhotoScope";
import { FOODS_MESSAGES } from "../messages";

/** «Saved», or «deleted» and «carbohydrates updated» with the way back. It lives in the navigation state, so it is gone once dismissed or left. */
export function FlashBar({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(FOODS_MESSAGES);
  const { locale } = useLocale();
  const location = useLocation();
  const navigate = useNavigate();
  const photos = usePhotoService();
  const [failed, setFailed] = useState(false);
  const fromState = readFlash(location.state);
  // «Saved» is told once: it is kept here and taken off the history entry, so a reload does not tell it again. The others stay in the entry, because their undo must survive a reload.
  const [saved, setSaved] = useState<Flash | null>(fromState?.kind === "saved" ? fromState : null);
  const clear = (): void => void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  useEffect(() => {
    if (fromState?.kind !== "saved") return;
    setSaved(fromState);
    clear();
    // Only a new «saved» in the navigation state matters.
  }, [fromState?.kind === "saved" ? fromState.name : null]);
  const flash = fromState === null || fromState.kind === "saved" ? saved : fromState;
  if (flash === null) return null;

  async function undo(): Promise<void> {
    if (flash?.kind === "reread") {
      if (await undoReread(runtime, flash.undo)) clear();
      else setFailed(true);
      return;
    }
    if (flash?.kind === "merged") {
      if (!(await undoMerge(runtime, flash.undo))) return setFailed(true);
      // The duplicate is back: its picture must not be removed from the cloud.
      for (const entry of flash.undo) {
        const made = entry.collection === "foods" && entry.data !== null ? foodFromData(entry.data) : null;
        if (made?.ok && made.value.photo?.source === "own") await photos?.cancelDiscard(made.value.photo.path);
      }
      clear();
      return;
    }
    if (flash?.kind !== "deleted") return;
    if (await restoreRecords(runtime, flash.restore)) {
      // The food is back: its picture must not be removed from the cloud.
      for (const entry of flash.restore) {
        const made = entry.collection === "foods" ? foodFromData(entry.data) : null;
        if (made?.ok && made.value.photo?.source === "own") await photos?.cancelDiscard(made.value.photo.path);
      }
      clear();
    } else setFailed(true);
  }

  return (
    <Snackbar
      action={
        <>
          {flash.kind !== "saved" && (
            <Button variant="text" onClick={() => void undo()}>
              {t("flash.undo")}
            </Button>
          )}
          <Button variant="text" onClick={() => (flash.kind === "saved" ? setSaved(null) : clear())}>
            {t("flash.dismiss")}
          </Button>
        </>
      }
    >
      {flash.kind === "merged"
        ? `${t("flash.merged")} «${flash.name}»`
        : flash.kind === "reread"
        ? t(flash.changed === 0 ? "flash.rereadNone" : `flash.reread.${pluralOf(flash.changed, locale)}`).replace("{n}", String(flash.changed))
        : `${t(flash.kind === "saved" ? "flash.saved" : "flash.deleted")} «${flash.name}»`}
      {failed && ` · ${t("flash.undoFailed")}`}
    </Snackbar>
  );
}
