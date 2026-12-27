import { foodToData, putRecord } from "@sinew/data";
import { NUTRIENT_KEYS, findDuplicates, normalizeBarcode, offToFoodInput, type NutrientKey, type OffImport, type OffProduct } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, EmptyState, ErrorState, NutriScoreBadge, PageHeader, Skeleton, Switch, VisuallyHidden } from "@sinew/ui";
import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCollection } from "../../../data/useCollection";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { PHOTO_PATH, readScanned } from "../capture/nav";
import { CAPTURE_MESSAGES } from "../capture/messages";
import { readBack, withPick } from "../lib/back";
import { DuplicateList } from "../components/DuplicateList";
import styles from "../Foods.module.css";
import { buildFood, formFromFoodInput, keptFromOrigin, type FoodDraft } from "../lib/food-form";
import { formatAmount } from "../lib/numbers";
import { readFoods } from "../lib/records";
import { FOODS_MESSAGES } from "../messages";
import { FoodThumb } from "../photo/FoodThumb";
import { PHOTO_MESSAGES } from "../photo/messages";
import photoStyles from "../photo/Photo.module.css";
import { useOffProduct } from "./hooks";
import { additiveNames } from "./quality";
import { ERROR_KEY, OffAttribution } from "./OffSearchPage";

/**
 * `/foods/off/:code`: what Open Food Facts says about one product, before anything is saved. A result of the search opens
 * here, and so will a camera scan: both only need the barcode in the URL.
 */
export function OffPreviewPage({ code }: { readonly code: string }) {
  const t = useCatalog(FOODS_MESSAGES);
  const scan = useCatalog(CAPTURE_MESSAGES);
  const scanned = readScanned(useLocation().state);
  const normal = normalizeBarcode(code);
  return (
    <>
      {/* A scan comes back to the scanner it left (with the editor it started from); a search result, to the search. */}
      <PageHeader back={scanned === null ? <BackLink to="/foods/off">{t("off.title")}</BackLink> : <BackLink to={PHOTO_PATH} state={{ entry: scanned }}>{scan("photo.title")}</BackLink>} title={t("preview.title")} />
      {normal.ok ? (
        <WithRuntime>{(runtime) => <Preview runtime={runtime} code={normal.value} />}</WithRuntime>
      ) : (
        <ErrorState title={t("off.badBarcodeTitle")} action={
            <Link to="/foods/off" className={buttonClassName("tonal")}>
              {t("preview.back")}
            </Link>
          }>
          {t(`off.bad.${normal.error}`)}
        </ErrorState>
      )}
      <OffAttribution />
    </>
  );
}

function Preview({ runtime, code }: { readonly runtime: AppRuntime; readonly code: string }) {
  const t = useCatalog(FOODS_MESSAGES);
  const { state, retry } = useOffProduct(code);
  const foodsState = useCollection(runtime, "foods");

  if (state.status === "idle" || state.status === "loading") {
    return (
      <div className={styles["stack"]} role="status">
        <Skeleton height="6rem" />
        <VisuallyHidden>{t("off.loading")}</VisuallyHidden>
      </div>
    );
  }
  if (state.status === "failed") {
    if (state.error.kind === "not-found") {
      return (
        <EmptyState
          title={t("off.notFoundTitle")}
          action={
            <Link to={`/foods/new?barcode=${code}`} className={buttonClassName("tonal")}>
              {t("off.createByHand")}
            </Link>
          }
        >
          {t("off.notFoundBody")}
        </EmptyState>
      );
    }
    return (
      <ErrorState title={t(ERROR_KEY[state.error.kind])} action={<Button onClick={retry}>{t("off.retry")}</Button>}>
        {state.error.kind === "network" ? t("off.error.networkBody") : t("off.error.otherBody")}
      </ErrorState>
    );
  }
  return <ProductPreview runtime={runtime} product={state.value} stale={state.stale} code={code} foodsState={foodsState} />;
}

function ProductPreview({ runtime, product, stale, code, foodsState }: { readonly runtime: AppRuntime; readonly product: OffProduct; readonly stale: boolean; readonly code: string; readonly foodsState: ReturnType<typeof useCollection> }) {
  const t = useCatalog(FOODS_MESSAGES);
  const photos = useCatalog(PHOTO_MESSAGES);
  const { locale } = useLocale();
  const navigate = useNavigate();
  const scanned = readScanned(useLocation().state);
  /** The shopping list's «Replace with…» sent the scan: after the save the list opens with this food chosen. */
  const back = scanned === null ? null : readBack(scanned.from.split("?")[1] ?? "");
  const [busy, setBusy] = useState(false);
  /** The serving Open Food Facts states becomes the size of one piece only when the person turns this on. */
  const [servingAsPiece, setServingAsPiece] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const mapped = offToFoodInput(product, "off-preview");
  if (!mapped.ok) {
    return (
      <ErrorState title={t("preview.cannotImport")} action={
            <Link to="/foods/off" className={buttonClassName("tonal")}>
              {t("preview.back")}
            </Link>
          }>
        {mapped.error === "missing-name" ? t("preview.noName") : t("preview.implausible")}
      </ErrorState>
    );
  }
  const imported = mapped.value;
  const { input } = imported;
  const foods = foodsState.status === "ready" ? readFoods(foodsState.records).items : [];
  const duplicates = findDuplicates(
    { id: input.id, name: input.name, brand: input.brand ?? null, barcode: input.barcode ?? null, basis: input.basis, per100: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, input.per100[k] ?? null])) as Record<NutrientKey, number | null> },
    foods,
  );

  function draftOf(imp: OffImport): FoodDraft {
    const letter = imp.input.nutriScore;
    const picture = imp.input.photo;
    const form = formFromFoodInput(imp.input);
    return {
      form: servingAsPiece && imp.servingSize !== null ? { ...form, piece: { amount: imp.servingSize.amount, unit: imp.servingSize.unit } } : form,
      origin: {
        code,
        derived: [...imp.derived],
        discarded: [...imp.discarded],
        nutriScore:
          letter === undefined || letter === null || letter.readFrom === undefined || letter.readFrom === null
            ? null
            : { grade: letter.grade, basis: letter.readFrom.basis, per100: Object.fromEntries(NUTRIENT_KEYS.map((k) => [k, letter.readFrom?.per100[k] ?? null])) as Record<NutrientKey, number | null> },
        photo: picture !== undefined && picture !== null && picture.source === "open-food-facts" ? { url: picture.url, largeUrl: picture.largeUrl ?? null } : null,
      },
    };
  }

  /** The form, already filled in: to correct a value, add the price or a photo before saving. */
  const review = (draft: FoodDraft): void => void navigate(`/foods/new?off=${code}${back === null ? "" : `&back=${encodeURIComponent(back)}`}`, { state: { draft } });

  /** Saves the product as it is shown here: the same food the form would save untouched. One the form would refuse opens there, where the field to fix is marked. */
  async function save(imp: OffImport): Promise<void> {
    if (busy) return;
    const draft = draftOf(imp);
    const ctx = runtime.data.ctx;
    const id = ctx.newId();
    const food = buildFood(draft.form, id, keptFromOrigin(draft.origin));
    if (!food.ok) return review(draft);
    setBusy(true);
    setFailure(null);
    const written = await putRecord(ctx, { collection: "foods", id }, foodToData(food.value));
    if (!written.ok) {
      setFailure(written.error.code === "invalid-record" ? written.error.reason : written.error.code);
      setBusy(false);
      return;
    }
    if (back !== null) void navigate(withPick(back, id), { replace: true });
    else void navigate("/foods", { state: { kind: "saved", name: food.value.name } });
  }

  return (
    <>
      {stale && (
        <p className={`${styles["notice"]} ${styles["warning"]}`} role="status">
          <span className={styles["noticeText"]}>{t("off.stale")}</span>
        </p>
      )}
      <section className={styles["section"]} aria-labelledby="preview-name">
        <h2 id="preview-name" className={styles["productName"]}>
          {input.name}
        </h2>
        {input.brand !== null && input.brand !== undefined && <p className={styles["lead"]}>{input.brand}</p>}
        <p className={styles["lead"]}>
          {t("form.barcode")}: {code} · {t(`basis.${input.basis}`)}
        </p>
        {(input.photo?.source === "open-food-facts" || input.nutriScore != null) && (
          <div className={photoStyles["block"]}>
            <FoodThumb size="card" photo={input.photo ?? null} />
            <div className={photoStyles["blockText"]}>
              {input.nutriScore != null && <NutriScoreBadge size="m" grade={input.nutriScore.grade} label={photos("nutri.label").replace("{grade}", input.nutriScore.grade.toUpperCase())} />}
              {input.photo?.source === "open-food-facts" && <p className={photoStyles["small"]}>{photos("photo.off")}</p>}
            </div>
          </div>
        )}
        {(product.novaGroup != null || (product.additives != null && product.additives.length > 0)) && (
          <div className={styles["stack"]}>
            <h3 className={styles["sectionTitle"]}>{t("preview.quality")}</h3>
            {product.novaGroup != null && (
              <p className={styles["lead"]}>
                {t("preview.nova").replace("{n}", String(product.novaGroup)).replace("{label}", t(`preview.nova.${product.novaGroup}`))}. {t("preview.novaNote")}
              </p>
            )}
            {product.additives != null && product.additives.length > 0 && (
              <p className={styles["lead"]}>
                {t("preview.additives").replace("{n}", String(additiveNames(product.additives).length)).replace("{list}", additiveNames(product.additives).join(", "))}. {t("preview.additivesNote")}
              </p>
            )}
          </div>
        )}
        {imported.ignored.includes("nutri-score") && <p className={styles["lead"]}>{photos("preview.ignoredLetter")}</p>}
        {imported.ignored.includes("photo") && <p className={styles["lead"]}>{photos("preview.ignoredPhoto")}</p>}
        <dl className={styles["facts"]}>
          {NUTRIENT_KEYS.map((key) => {
            const value = input.per100[key] ?? null;
            return (
              <div key={key} className={styles["pair"]}>
                <dt>{t(`short.${key}`)}</dt>
                <dd>{value === null ? <span className={styles["missing"]}>{t("preview.missing")}</span> : `${formatAmount(value, locale, 2)} ${key === "kcal" ? "kcal" : "g"}`}</dd>
              </div>
            );
          })}
        </dl>
        {imported.derived.length > 0 && (
          <ul className={styles["plainList"]}>
            {imported.derived.map((d) => (
              <li key={d}>{t(`import.derived.${d}`)}</li>
            ))}
          </ul>
        )}
        {imported.discarded.length > 0 && <p className={styles["lead"]}>{t("import.discarded").replace("{list}", imported.discarded.map((k) => t(`short.${k}`)).join(", "))}</p>}
        {input.packSize !== null && input.packSize !== undefined && (
          <p className={styles["lead"]}>
            {t("form.pack")}: {formatAmount(input.packSize.amount, locale, 2)} {t(`unit.${input.packSize.unit}`)}
          </p>
        )}
        {imported.servingSize !== null && (
          <>
            <Switch checked={servingAsPiece} onChange={setServingAsPiece}>
              {t("preview.serving").replace("{amount}", `${formatAmount(imported.servingSize.amount, locale, 2)} ${t(`unit.${imported.servingSize.unit}`)}`)}
            </Switch>
            <p className={styles["lead"]}>{t("preview.servingHelp")}</p>
          </>
        )}
        {input.confirmed !== true && <p className={styles["lead"]}>{t("preview.incomplete")}</p>}
      </section>
      {duplicates.length > 0 && <DuplicateList matches={duplicates} />}
      {failure !== null && (
        <p className={`${styles["notice"]} ${styles["problem"]}`} role="alert">
          <span className={styles["noticeText"]}>
            {t("edit.saveFailed")} {failure}
          </span>
        </p>
      )}
      <ActionBar
        sticky
        secondary={
          <Button variant="tonal" onClick={() => review(draftOf(imported))}>
            {t("preview.review")}
          </Button>
        }
        primary={
          // Until the foods are read a possible duplicate is not known yet: saving waits for it.
          <Button busy={busy} disabled={foodsState.status === "loading"} onClick={() => void save(imported)}>
            {duplicates.length > 0 ? t("preview.saveAnyway") : t("edit.save")}
          </Button>
        }
      />
    </>
  );
}
