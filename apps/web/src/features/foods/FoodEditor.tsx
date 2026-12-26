import { foodPriceToData, foodToData, putRecords, removeRecord, type FoodPrice } from "@sinew/data";
import { findDuplicates, NUTRI_SCORE_GRADES, nutriScoreIsStale, type Food, type NutriScoreGrade, type NutrientKey } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Card } from "@sinew/ui";
import { useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { useLocale } from "../../i18n/LocaleProvider";
import { SelectField } from "./components/controls";
import { DuplicateList } from "./components/DuplicateList";
import { FoodForm, type SizeField } from "./FoodForm";
import styles from "./Foods.module.css";
import { buildFood, buildPrice, changedFields, FoodDraftSchema, keptFromOrigin, missingNutrients, NOTHING_KEPT, sameForm, type AppliedField, type FoodDraft, type KeptFields, type FoodForm as FoodFormValue, type FormProblem } from "./lib/food-form";
import { CaptureStrip } from "./capture/CaptureStrip";
import { useCapture } from "./capture/links";
import type { Applied } from "./capture/nav";
import { FillSheet } from "./aifill/FillSheet";
import { AI_FILL_HASH } from "./aifill/nav";
import { deleteRecords } from "./lib/flash";
import { localIsoDate } from "./lib/numbers";
import { useDraft } from "./lib/use-draft";
import { readBack, withPick } from "./lib/back";
import { FOODS_MESSAGES } from "./messages";
import { commitPhoto, planPhoto } from "./photo/plan";
import { KEEP_PHOTO, PhotoField, type PhotoDraft } from "./photo/PhotoField";
import { FoodNutriBadge } from "./photo/FoodNutriBadge";
import { PhotoScope, usePhotoService } from "./photo/PhotoScope";

export interface FoodEditorProps {
  readonly runtime: AppRuntime;
  /** The id of the food being edited, or `null` for a new one. */
  readonly id: string | null;
  /** What the form shows when there is no draft: the stored food, or an empty form. */
  readonly baseline: FoodFormValue;
  readonly existingPrice: FoodPrice | undefined;
  /** What the stored food has that this form cannot edit (the Nutri-Score letter and the photo): saved back unchanged. */
  readonly kept?: KeptFields;
  /** The foods already stored, to warn about a possible duplicate of a new one. */
  readonly foods: readonly Food[];
  /** How many recipes use this food (their ingredient will be reported missing after a delete). */
  readonly recipesUsing: number;
  /** Path and query of this screen: the draft is kept per route. */
  readonly routeKey: string;
  /** A draft handed over by the screen that sent the person here (an import). A draft already stored for this route wins over it. */
  readonly seed?: FoodDraft | null;
  /** What a scan or a photo gave back (read from the address by the page): applied to the form once, when the editor opens. */
  readonly applied?: Applied | null;
}

const sameDraft = (a: FoodDraft, b: FoodDraft): boolean => a.origin === null && b.origin === null && sameForm(a.form, b.form);

/** Creates or edits one food. Unsaved changes live in a draft per route until they are saved or explicitly discarded. */
export function FoodEditor(props: FoodEditorProps) {
  return (
    <PhotoScope runtime={props.runtime}>
      <FoodEditorBody {...props} />
    </PhotoScope>
  );
}

function FoodEditorBody({ runtime, id, baseline, existingPrice, kept: storedKept = NOTHING_KEPT, foods, recipesUsing, routeKey, seed = null, applied = null }: FoodEditorProps) {
  const t = useCatalog(FOODS_MESSAGES);
  const photos = usePhotoService();
  const [photoEdit, setPhotoEdit] = useState<PhotoDraft>(KEEP_PHOTO);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const beforeApply = useRef<FoodFormValue | null>(null);
  const { draft, setDraft, dirty, restored, opened, version, replace, discard, finish } = useDraft<FoodDraft>({
    routeKey,
    schema: FoodDraftSchema,
    baseline: { form: baseline, origin: null },
    seed,
    same: sameDraft,
    adopt: applied === null ? null : (previous) => {
      beforeApply.current = previous.form;
      return { ...previous, form: applied.form };
    },
  });
  // The fields the last scan, photo or AI filled in stay outlined until the person edits them.
  const [appliedFields, setAppliedFields] = useState<readonly AppliedField[]>(() => (applied === null || beforeApply.current === null ? [] : changedFields(beforeApply.current, applied.form)));
  const capture = useCapture({ routeKey, id, form: draft.form, applied });
  const location = useLocation();
  const sheetOpen = location.hash === AI_FILL_HASH;
  const { form, origin } = draft;
  // A food being made from an Open Food Facts product carries that product's letter and picture until it is saved.
  const carried = useMemo(() => (id === null ? keptFromOrigin(origin) : storedKept), [id, origin, storedKept]);
  // The letter can be typed or taken off by hand (it is then the person's, never Open Food Facts'); untouched, it is carried over as it was (SNW-495).
  const [chosenGrade, setChosenGrade] = useState<NutriScoreGrade | "" | null>(null);
  const kept = useMemo<KeptFields>(() => {
    if (chosenGrade === null) return carried;
    if (chosenGrade === "") return { ...carried, nutriScore: null };
    return { ...carried, nutriScore: carried.nutriScore?.grade === chosenGrade ? carried.nutriScore : { grade: chosenGrade, source: "user" } };
  }, [carried, chosenGrade]);
  const [problems, setProblems] = useState<readonly FormProblem[]>([]);
  const [invalidQuantities, setInvalidQuantities] = useState<ReadonlySet<SizeField>>(new Set());
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  // What the source did not give, fixed when the draft opens: those fields keep their «missing in the source» note until filled.
  const [sourceMissing] = useState<readonly NutrientKey[]>(() => (opened === null || opened.origin === null ? [] : missingNutrients(opened.form)));

  const duplicates = useMemo(() => {
    if (id !== null) return [];
    const candidate = buildFood(form, "draft");
    return candidate.ok ? findDuplicates(candidate.value, foods) : [];
  }, [id, form, foods]);

  // The letter stays when the values change, but it is no longer what the label said: the screen says so.
  const withLetter = useMemo(() => {
    if (kept.nutriScore === null) return null;
    const current = buildFood(form, id ?? "draft", { nutriScore: kept.nutriScore, photo: null });
    return current.ok ? current.value : null;
  }, [form, id, kept]);
  const staleLetter = withLetter !== null && withLetter.nutriScore !== null && nutriScoreIsStale(withLetter) ? withLetter.nutriScore.source : null;

  const change = (patch: Partial<FoodFormValue>): void => {
    const edited = (["name", "brand", "barcode"] as const).filter((key) => key in patch);
    if (edited.length > 0) setAppliedFields((current) => current.filter((f) => !(edited as readonly string[]).includes(f)));
    setDraft((current) => ({ ...current, form: { ...current.form, ...patch } }));
  };
  const setNutrient = (key: NutrientKey, text: string): void => {
    setAppliedFields((current) => current.filter((f) => f !== `per100.${key}`));
    setDraft((current) => ({ ...current, form: { ...current.form, per100: { ...current.form.per100, [key]: text } } }));
  };
  const setQuantityStatus = (field: SizeField, invalid: boolean): void =>
    setInvalidQuantities((current) => {
      if (current.has(field) === invalid) return current;
      const next = new Set(current);
      if (invalid) next.add(field);
      else next.delete(field);
      return next;
    });

  /** Closes the AI sheet: Back when the sheet was opened from this editor, else the editor's own address in its place. */
  function closeSheet(): void {
    // Opened with the sheet already on (by address): there is no editor entry to go back to.
    if (location.key === "default" || seed !== null) void navigate(routeKey, { replace: true });
    else void navigate(-1);
  }

  function applyFromSheet(result: Applied): void {
    setAppliedFields(changedFields(form, result.form));
    replace((current) => ({ ...current, form: result.form }));
    capture.showApplied(result);
    closeSheet();
  }

  function discardChanges(): void {
    discard();
    setProblems([]);
    setInvalidQuantities(new Set());
  }

  async function save(): Promise<void> {
    if (busy) return;
    setBusy(true);
    const ctx = runtime.data.ctx;
    const foodId = id ?? ctx.newId();
    const plan = await planPhoto(photoEdit, kept.photo, ctx.now());
    const food = buildFood(form, foodId, { nutriScore: kept.nutriScore, photo: plan.photo });
    const price = buildPrice(form, localIsoDate(ctx.now()), existingPrice);
    const found: FormProblem[] = [...(food.ok ? [] : food.error), ...(price.ok ? [] : price.error)];
    if (invalidQuantities.size > 0) found.push({ field: "form", code: "quantity" });
    setProblems(found);
    if (!food.ok || !price.ok || found.length > 0) return setBusy(false);

    setFailure(null);
    const failWith = (reason: string): void => {
      setFailure(reason);
      setBusy(false);
    };
    // The thumbnail is kept on the device (and queued for the cloud) before the record says it exists.
    await commitPhoto(photos, plan);
    // The food and its price are one write: if the price cannot be stored the food is not saved either (SNW-335).
    const foodKey = { collection: "foods", id: foodId };
    const priceId = existingPrice?.id ?? ctx.newId();
    const writes = [{ key: foodKey, data: foodToData(food.value) }, ...(price.value === null ? [] : [{ key: { collection: "food_prices", id: priceId }, data: foodPriceToData({ id: priceId, foodId, price: price.value }) }])];
    const written = await putRecords(ctx, writes);
    if (!written.ok) return failWith(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
    if (price.value === null && existingPrice !== undefined) {
      const removed = await removeRecord(ctx, { collection: "food_prices", id: existingPrice.id });
      if (!removed.ok && removed.error.code !== "not-found") return failWith(removed.error.code);
    }
    finish();
    // A new food started from the shopping list's «Replace with…» sheet: back to the list, with it already chosen.
    const back = id === null ? readBack(location.search) : null;
    if (back !== null) void navigate(withPick(back, foodId), { replace: true });
    else void navigate("/foods", { state: { kind: "saved", name: food.value.name } });
  }

  async function remove(): Promise<void> {
    if (id === null || busy) return;
    setBusy(true);
    const keys = [{ collection: "foods", id }, ...(existingPrice === undefined ? [] : [{ collection: "food_prices", id: existingPrice.id }])];
    const restore = await deleteRecords(runtime, keys);
    if (restore === "failed") {
      setFailure(t("edit.deleteFailed"));
      setBusy(false);
      return;
    }
    // The object leaves the cloud after a grace period, so that «Undo» brings the food back with its picture.
    if (kept.photo?.source === "own" && photos !== null) await photos.discard(kept.photo.path);
    finish();
    void navigate("/foods", { state: { kind: "deleted", name: baseline.name, restore } });
  }

  const missingNow = missingNutrients(form);
  const listOf = (keys: readonly NutrientKey[]): string => keys.map((k) => t(`short.${k}`)).join(", ");

  return (
    <>
      {origin !== null && (
        <div className={`${styles["notice"]} ${styles["warning"]}`} role="status">
          <div className={styles["noticeText"]}>
            <p className={styles["plain"]}>{t("import.banner").replace("{code}", origin.code)}</p>
            <ul className={styles["plainList"]}>
              {origin.derived.map((d) => (
                <li key={d}>{t(`import.derived.${d}`)}</li>
              ))}
              {origin.discarded.length > 0 && <li>{t("import.discarded").replace("{list}", listOf(origin.discarded))}</li>}
              {missingNow.length > 0 && <li>{t("import.missing").replace("{list}", listOf(missingNow))}</li>}
            </ul>
          </div>
        </div>
      )}
      {restored && origin === null && !capture.justApplied && (
        <p className={styles["notice"]} role="status">
          <span className={styles["noticeText"]}>{t("draft.restored")}</span>
        </p>
      )}
      {capture.notices}
      {sheetOpen && <FillSheet runtime={runtime} id={id} form={form} onApply={applyFromSheet} onClose={closeSheet} />}
      {duplicates.length > 0 && <DuplicateList matches={duplicates} />}
      <FoodForm
        form={form}
        version={version}
        problems={problems}
        flagMissing={sourceMissing}
        appliedFields={appliedFields}
        locale={locale}
        priceOrigin={form.priceAiAt !== null ? { provenance: "estimated", source: "ai-estimate" } : existingPrice === undefined ? null : { provenance: existingPrice.price.source === "ai-estimate" ? "estimated" : "measured", source: existingPrice.price.source }}
        onChange={change}
        onNutrient={setNutrient}
        onQuantityStatus={setQuantityStatus}
        onPhoto={capture.photo}
        onLabelPhoto={capture.labelPhoto}
        strip={<CaptureStrip mode={id === null ? "new" : "edit"} onPhoto={capture.photo} onAiFill={capture.aiFill} />}
        staleLetter={staleLetter}
        letter={withLetter === null ? null : <FoodNutriBadge food={withLetter} size="m" titled />}
        letterField={
          <SelectField
            label={t("form.nutriScore")}
            value={kept.nutriScore?.grade ?? ""}
            options={[{ value: "", label: t("form.nutriScoreNone") }, ...NUTRI_SCORE_GRADES.map((grade) => ({ value: grade, label: grade.toUpperCase() }))]}
            onChange={(value) => setChosenGrade(NUTRI_SCORE_GRADES.find((grade): grade is NutriScoreGrade => grade === value) ?? "")}
          />
        }
        photoSlot={<PhotoField current={kept.photo} edit={photoEdit} onEdit={setPhotoEdit} barcode={form.barcode.trim()} />}
        footer={
          <div className={styles["editorFooter"]}>
            {problems.length > 0 && (
              <p className={`${styles["notice"]} ${styles["problem"]}`} role="alert">
                <span className={styles["noticeText"]}>{t("edit.fixFields")}</span>
              </p>
            )}
            {failure !== null && (
              <p className={`${styles["notice"]} ${styles["problem"]}`} role="alert">
                <span className={styles["noticeText"]}>
                  {t("edit.saveFailed")} {failure}
                </span>
              </p>
            )}
            <ActionBar
              sticky
              primary={
                <Button busy={busy} onClick={() => void save()}>
                  {t("edit.save")}
                </Button>
              }
              {...(dirty
                ? {
                    tertiary: (
                      <Button variant="text" onClick={discardChanges}>
                        {t("draft.discard")}
                      </Button>
                    ),
                  }
                : {})}
            />
            {id !== null && (
              <Card className={styles["removal"]} aria-label={t("edit.delete")}>
                <p className={styles["fieldHint"]}>
                  {recipesUsing > 0 && `${t("edit.usedIn").replace("{n}", String(recipesUsing))} `}
                  {t("edit.deleteHint")}
                </p>
                <Link to={`/foods/${id}/merge`} className={buttonClassName("tonal")}>
                  {t("edit.merge")}
                </Link>
                <Button variant="danger" busy={busy} onClick={() => void remove()}>
                  {t("edit.delete")}
                </Button>
              </Card>
            )}
          </div>
        }
      />
    </>
  );
}
