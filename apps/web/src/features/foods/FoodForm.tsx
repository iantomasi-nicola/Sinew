import { AISLES, FOOD_ROLES, NUTRIENT_KEYS, createQuantity, type Aisle, type FoodRole, type NutrientKey, type NutriScoreSource, type Provenance, type Unit } from "@sinew/domain";
import { Button, Card, Field, ProvenanceBadge, QuantityField, SegmentedControl, Switch } from "@sinew/ui";
import { useState, type ReactNode } from "react";
import { useCatalog } from "../../i18n/catalog";
import { Icon } from "../../icons/Icon";
import { SelectField, TextAreaField, ValueField } from "./components/controls";
import styles from "./Foods.module.css";
import { defaultPricePer, type AppliedField, type FieldKey, type FoodForm as FoodFormValue, type FormProblem } from "./lib/food-form";
import { FOODS_MESSAGES, type FoodsKey } from "./messages";
import { ReferenceSource } from "./reference/ReferenceSource";

export type SizeField = "piece" | "pack" | "price";

export interface FoodFormProps {
  readonly form: FoodFormValue;
  /** Changes whenever the whole form is replaced (draft discarded), so the uncontrolled quantity fields start again from the new values. */
  readonly version: number;
  readonly problems: readonly FormProblem[];
  /** Nutrients to flag as «missing in the source» (an import): they stay empty, never 0. */
  readonly flagMissing: readonly NutrientKey[];
  /** The fields a scan, a photo or the AI just filled in: outlined until the person edits them (SNW-341). */
  readonly appliedFields?: readonly AppliedField[];
  readonly locale: "it" | "en";
  /** The price already stored, to say where it comes from. */
  readonly priceOrigin: { readonly provenance: Provenance; readonly source: "user" | "observed" | "ai-estimate" } | null;
  readonly onChange: (patch: Partial<FoodFormValue>) => void;
  readonly onNutrient: (key: NutrientKey, text: string) => void;
  readonly onQuantityStatus: (field: SizeField, invalid: boolean) => void;
  /** The shortcut beside the barcode: it opens the one photo screen. The button exists only when a handler is given: no handler, no dead button. */
  readonly onPhoto?: () => void;
  /** The «Photo of the label» button of the values panel: it opens the photo screen on the label mode. No handler, no button. */
  readonly onLabelPhoto?: () => void;
  /** The strip of ways to start or update the food (photo, code, description, AI fill): the first thing on the screen. */
  readonly strip?: ReactNode;
  /** Set when the stored Nutri-Score letter was read from values that are no longer the food's: it stays, and the screen says where it comes from. */
  readonly staleLetter?: NutriScoreSource | null;
  /** The Nutri-Score badge of the food, shown with the values it describes. */
  readonly letter?: ReactNode;
  /** The control to type the letter by hand or take it off (the editor owns what happens to it). */
  readonly letterField?: ReactNode;
  /** The photo block (picture, source, buttons): the editor owns what happens to it. Shown at the top of the side column. */
  readonly photoSlot?: ReactNode;
  /** What closes the screen: its messages and the action bar. It is part of the layout (the last stop of the keyboard, the bottom right on a desktop). */
  readonly footer?: ReactNode;
}

const UNIT_KEYS: Readonly<Record<Unit, FoodsKey>> = { g: "unit.g", kg: "unit.kg", ml: "unit.ml", l: "unit.l", piece: "unit.piece", pack: "unit.pack" };

/** The unit of each nutrient is a measurement symbol, the same in every language. */
const NUTRIENT_UNIT: Readonly<Record<NutrientKey, string>> = { kcal: "kcal", protein: "g", carbs: "g", fat: "g", fibre: "g", sugars: "g", saturated: "g", salt: "g" };

/**
 * The fields of a food, all in view and close together: identity, the values per 100 g/ml, and pack and price. It holds no
 * state of its own: the editor owns the form, the draft and the saving.
 */
export function FoodForm({ form, version, problems, flagMissing, locale, priceOrigin, onChange, onNutrient, onQuantityStatus, onPhoto, onLabelPhoto, appliedFields = [], strip, staleLetter = null, letter = null, letterField, photoSlot, footer }: FoodFormProps) {
  const t = useCatalog(FOODS_MESSAGES);
  const separator = locale === "it" ? "," : ".";
  const massOrVolume: readonly [Unit, ...Unit[]] = form.basis === "g" ? ["g", "kg"] : ["ml", "l"];
  const priceUnits: readonly [Unit, ...Unit[]] = form.basis === "g" ? ["kg", "g", "piece", "pack"] : ["l", "ml", "piece", "pack"];
  const unitName = (unit: Unit): string => t(UNIT_KEYS[unit]);
  const quantityMessages = { negative: t("qty.negative"), notANumber: t("qty.notANumber"), incompatible: t("qty.incompatible") };
  const problemOf = (field: FieldKey): string | undefined => {
    const found = problems.find((p) => p.field === field);
    return found === undefined ? undefined : t(`problem.${found.code}`);
  };
  const isApplied = (field: AppliedField): boolean => appliedFields.includes(field);
  const mark = (field: AppliedField): { className?: string } => (isApplied(field) ? { className: styles["applied"] ?? "" } : {});
  const remount = `${version}-${form.basis}`;
  const asQuantity = (size: { readonly amount: number; readonly unit: Unit } | null) => {
    if (size === null) return null;
    const made = createQuantity(size.amount, size.unit);
    return made.ok ? made.value : null;
  };
  const sizeChange = (field: "piece" | "pack") => (value: { readonly amount: number; readonly unit: Unit } | null, status: string) => {
    onQuantityStatus(field, status === "invalid");
    onChange({ [field]: value === null ? null : { amount: value.amount, unit: value.unit } });
  };
  // Changing the basis wipes what is written in grams or litres: say so, once, only when something was there to lose.
  const [wiped, setWiped] = useState<Pick<FoodFormValue, "basis" | "piece" | "pack" | "pricePer"> | null>(null);
  const hasSizes = form.piece !== null || form.pack !== null || form.priceAmount.trim() !== "";
  const portionUnit = form.portionUnit === null ? form.basis : unitName(form.portionUnit);
  const showRange = form.role !== "" || form.portionMin.trim() !== "" || form.portionMax.trim() !== "";

  return (
    <>
    {strip}
    <div className={styles["editor"]}>
      <div className={styles["editorMain"]}>
        <Card className={styles["panel"]} aria-labelledby="food-basics">
          <div className={styles["panelHead"]}>
            <h2 id="food-basics" className={styles["sectionTitle"]}>
              {t("form.basics")}
            </h2>
          </div>
          <div className={styles["identity"]}>
            <Field label={t("form.name")} name="name" autoComplete="off" {...mark("name")} value={form.name} onChange={(event) => onChange({ name: event.target.value })} {...errorOf(problemOf("name"))} />
            <Field
              label={t("form.barcode")}
              name="barcode"
              {...mark("barcode")}
              inputMode="numeric"
              autoComplete="off"
              placeholder={t("form.barcodeFormat")}
              value={form.barcode}
              onChange={(event) => onChange({ barcode: event.target.value })}
              {...(onPhoto === undefined
                ? {}
                : {
                    action: (
                      <Button variant="tonal" onClick={onPhoto}>
                        {t("form.scan")}
                      </Button>
                    ),
                  })}
              {...errorOf(problemOf("barcode"))}
            />
            <Field label={t("form.brand")} name="brand" autoComplete="off" {...mark("brand")} value={form.brand} onChange={(event) => onChange({ brand: event.target.value })} />
            <SelectField
              label={t("form.aisle")}
              value={form.aisle}
              options={[{ value: "", label: t("form.aisleNone") }, ...AISLES.map((aisle) => ({ value: aisle, label: t(`aisle.${aisle}`) }))]}
              {...(form.aisle !== "" && form.aisleBy === "ai" ? { hint: t("form.aisleByAi") } : {})}
              onChange={(value) => {
                const aisle = AISLES.find((a): a is Aisle => a === value);
                onChange(aisle === undefined ? { aisle: "", aisleBy: null } : { aisle, aisleBy: "user" });
              }}
            />
          </div>
        </Card>

        <Card className={styles["panel"]} aria-labelledby="food-nutrition">
          <div className={styles["panelHead"]}>
            <h2 id="food-nutrition" className={styles["sectionTitle"]}>
              {t("form.nutrition")}
            </h2>
            <SegmentedControl
              label={t("form.basis")}
              value={form.basis}
              options={[
                { value: "g", label: t("form.per.g") },
                { value: "ml", label: t("form.per.ml") },
              ]}
              onChange={(value) => {
                setWiped(hasSizes ? { basis: form.basis, piece: form.piece, pack: form.pack, pricePer: form.pricePer } : null);
                onQuantityStatus("piece", false);
                onQuantityStatus("pack", false);
                onQuantityStatus("price", false);
                onChange({ basis: value, piece: null, pack: null, pricePer: defaultPricePer(value) });
              }}
            />
            {onLabelPhoto !== undefined && (
              <span className={styles["panelHeadEnd"]}>
                <Button variant="text" className={styles["labelPhoto"]} icon={<Icon name="camera" />} onClick={onLabelPhoto} title={t("form.labelPhoto")}>
                  <span className={styles["labelPhotoText"]}>{t("form.labelPhoto")}</span>
                </Button>
              </span>
            )}
          </div>
          {wiped !== null && (
            <p className={styles["fieldHint"]} role="status">
              {t("form.basisHint")}{" "}
              <Button
                variant="text"
                onClick={() => {
                  onChange(wiped);
                  setWiped(null);
                }}
              >
                {t("form.basisUndo")}
              </Button>
            </p>
          )}
          <div className={styles["values"]}>
            {NUTRIENT_KEYS.map((key) => {
              const flagged = flagMissing.includes(key) && form.per100[key].trim() === "";
              const error = problemOf(key);
              return (
                <ValueField
                  key={key}
                  label={t(`short.${key}`)}
                  unit={NUTRIENT_UNIT[key]}
                  name={key}
                  applied={isApplied(`per100.${key}`)}
                  inputMode="decimal"
                  autoComplete="off"
                  value={form.per100[key]}
                  onChange={(event) => onNutrient(key, event.target.value)}
                  {...(flagged ? { hint: t("form.missingInSource") } : {})}
                  {...errorOf(error)}
                />
              );
            })}
          </div>
          {problemOf("form") !== undefined && (
            <p className={styles["fieldError"]} role="alert">
              {problemOf("form")}
            </p>
          )}
          <div className={styles["valuesFoot"]}>
            {/* The confirmation and the Nutri-Score letter share one line: two short controls, not two rows. */}
            <div className={styles["verifyRow"]}>
              <Switch checked={form.confirmed} onChange={(confirmed) => onChange({ confirmed })}>
                {t("form.confirmed")}
              </Switch>
              {letterField}
            </div>
            <p className={styles["fieldHint"]}>
              <span>{t("form.nutritionHint")}</span> <span>{t(`source.${form.source}`)}</span>
            </p>
            {form.reference !== null && (
              <div className={`${styles["fieldHint"]} ${styles["wide"]}`}>
                <ReferenceSource reference={form.reference} generic />
              </div>
            )}
            {letter !== null && <div className={`${styles["fieldHint"]} ${styles["wide"]}`}>{letter}</div>}
            {staleLetter !== null && (
              <p className={`${styles["fieldHint"]} ${styles["wide"]}`} role="status">
                {t(`form.nutriScoreStale.${staleLetter}`)}
              </p>
            )}
          </div>
        </Card>
      </div>

      <div className={styles["editorSide"]}>
        {photoSlot}
        <Card className={`${styles["panel"]} ${styles["extras"]}`} aria-labelledby="food-extras">
          <div className={styles["panelHead"]}>
            <h2 id="food-extras" className={styles["sectionTitle"]}>
              {t("form.extras")}
            </h2>
            {priceOrigin !== null && form.priceAmount.trim() !== "" && (
              <span className={styles["panelHeadEnd"]}>
                <ProvenanceBadge provenance={priceOrigin.provenance} label={t(`price.${priceOrigin.source}`)} />
              </span>
            )}
          </div>
          <div className={styles["extrasGrid"]}>
            <QuantityField
              key={`piece-${remount}`}
              label={t("form.piece")}
              unitLabel={t("qty.unit")}
              units={massOrVolume}
              unitName={unitName}
              messages={quantityMessages}
              decimalSeparator={separator}
              defaultValue={asQuantity(form.piece)}
              onChange={sizeChange("piece")}
            />
            <QuantityField
              key={`pack-${remount}`}
              label={t("form.pack")}
              unitLabel={t("qty.unit")}
              units={massOrVolume}
              unitName={unitName}
              messages={quantityMessages}
              decimalSeparator={separator}
              defaultValue={asQuantity(form.pack)}
              onChange={sizeChange("pack")}
            />
            {problemOf("piece") !== undefined && (
              <p className={`${styles["fieldError"]} ${styles["wide"]}`} role="alert">
                {problemOf("piece")}
              </p>
            )}
            {problemOf("pack") !== undefined && (
              <p className={`${styles["fieldError"]} ${styles["wide"]}`} role="alert">
                {problemOf("pack")}
              </p>
            )}
            <Field
              label={t("form.priceAmount")}
              name="price"
              inputMode="decimal"
              autoComplete="off"
              value={form.priceAmount}
              onChange={(event) => onChange({ priceAmount: event.target.value, priceAiAt: null })}
              {...errorOf(problemOf("price"))}
            />
            <QuantityField
              key={`per-${remount}`}
              label={t("form.pricePer")}
              unitLabel={t("qty.unit")}
              units={priceUnits}
              unitName={unitName}
              messages={quantityMessages}
              decimalSeparator={separator}
              defaultValue={asQuantity(form.pricePer)}
              onChange={(value, status) => {
                onQuantityStatus("price", status === "invalid");
                // An empty reference is not «0 per unit»: the previous one stays until a valid one is typed.
                if (value !== null && value.amount > 0) onChange({ pricePer: { amount: value.amount, unit: value.unit }, priceAiAt: null });
              }}
            />
          </div>
          {/* The role in the plan shares the line of the notes; its portion range shows only once there is a role (or a range) to go with it. */}
          <div className={`${styles["planRow"]} ${showRange ? styles["withRange"] : ""}`}>
            <div className={styles["planRole"]}>
              <SelectField
                label={t("form.role")}
                value={form.role}
                options={[{ value: "", label: t("form.roleNone") }, ...FOOD_ROLES.map((role) => ({ value: role, label: t(`role.${role}`) }))]}
                onChange={(value) => onChange({ role: FOOD_ROLES.find((role): role is FoodRole => role === value) ?? "" })}
              />
              {showRange && (
                <div className={styles["rangePair"]}>
                  <ValueField
                    label={t("form.portionMin")}
                    unit={portionUnit}
                    name="portionMin"
                    inputMode="decimal"
                    autoComplete="off"
                    value={form.portionMin}
                    onChange={(event) => onChange({ portionMin: event.target.value })}
                    {...errorOf(problemOf("portion"))}
                  />
                  <ValueField
                    label={t("form.portionMax")}
                    unit={portionUnit}
                    name="portionMax"
                    inputMode="decimal"
                    autoComplete="off"
                    value={form.portionMax}
                    onChange={(event) => onChange({ portionMax: event.target.value })}
                  />
                </div>
              )}
              {showRange && (form.piece !== null || form.pack !== null || form.portionUnit !== null) && (
                <SelectField
                  label={t("form.portionUnit")}
                  value={form.portionUnit ?? ""}
                  options={[
                    { value: "", label: t(`unit.${form.basis}`) },
                    ...(form.piece !== null || form.portionUnit === "piece" ? [{ value: "piece", label: t("unit.piece") }] : []),
                    ...(form.pack !== null || form.portionUnit === "pack" ? [{ value: "pack", label: t("unit.pack") }] : []),
                  ]}
                  onChange={(value) => onChange({ portionUnit: value === "piece" ? "piece" : value === "pack" ? "pack" : null })}
                />
              )}
            </div>
            <TextAreaField
              className={styles["notes"]}
              label={t("form.description")}
              name="description"
              rows={1}
              value={form.description}
              maxLength={500}
              onChange={(event) => onChange({ description: event.target.value })}
              {...errorOf(problemOf("description"))}
            />
          </div>
        </Card>
        {footer}
      </div>
    </div>
    </>
  );
}

function errorOf(message: string | undefined): { readonly error: string } | Record<string, never> {
  return message === undefined ? {} : { error: message };
}
