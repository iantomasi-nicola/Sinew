import type { FoodPhotoInput } from "@sinew/domain";
import type { PhotoDraft } from "./PhotoField";
import { contentPath, FOOD_PHOTO_FOLDER } from "./content";
import type { PhotoService } from "./service";

/*
  What saving a food does with its photo, worked out before anything is written (so a form that cannot be saved touches
  nothing) and carried out after the form is known to be valid.
*/

export interface PhotoPlan {
  /** The photo the saved food will have. */
  readonly photo: FoodPhotoInput | null;
  /** A new thumbnail to keep on the device and send to the cloud. */
  readonly stage: { readonly path: string; readonly updatedAt: number; readonly blob: Blob } | null;
  /** The relative path of an own photo the food no longer uses. */
  readonly discard: string | null;
}

export async function planPhoto(edit: PhotoDraft, current: FoodPhotoInput | null, now: number): Promise<PhotoPlan> {
  const ownPath = current?.source === "own" ? current.path : null;
  if (edit.kind === "keep") return { photo: current, stage: null, discard: null };
  if (edit.kind === "none") return { photo: null, stage: null, discard: ownPath };
  const path = await contentPath(FOOD_PHOTO_FOLDER, edit.blob);
  return {
    photo: { source: "own", path, bytes: edit.blob.size, updatedAt: now },
    stage: { path, updatedAt: now, blob: edit.blob },
    // Another picture has another name: the old one is removed (unless another record still shows it, see the service).
    discard: ownPath !== null && ownPath !== path ? ownPath : null,
  };
}

export async function commitPhoto(service: PhotoService | null, plan: PhotoPlan): Promise<void> {
  if (service === null) return;
  if (plan.stage !== null) await service.stage({ path: plan.stage.path, updatedAt: plan.stage.updatedAt }, plan.stage.blob);
  if (plan.discard !== null) await service.discard(plan.discard);
}
