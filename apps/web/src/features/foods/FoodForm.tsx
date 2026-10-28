import { AISLES, NUTRIENT_KEYS, createQuantity, type Aisle, type NutrientKey, type Provenance, type Unit } from "@sinew/domain";
import { Button, Field, ProvenanceBadge, QuantityField, Switch } from "@sinew/ui";
import { Disclosure } from "../../components/Disclosure";
import { useCatalog } from "../../i18n/catalog";
import { SelectField, TextAreaField } from "./components/controls";
import styles from "./Foods.module.css";
import { defaultPricePer, type FieldKey, type FoodForm as FoodFormValue, type FormProblem } from "./lib/food-form";
import { FOODS_MESSAGES, type FoodsKey } from "./messages";

export type SizeField = "piece" | "pack" | "price";

export interface FoodFormProps {
  readonly form: FoodFormValue;
  /** Changes whenever the whole form is replaced (draft discarded), so the uncontrolled quantity fields start again from the new values. */
  readonly version: number;
  readonly problems: readonly FormProblem[];
  /** Nutrients to flag as «missing in the source» (an import): they stay empty, never 0. */
  readonly flagMissing: readonly NutrientKey[];
  readonly locale: "it" | "en";
  /** The price already stored, to say where it comes from. */
  readonly priceOrigin: { readonly provenance: Provenance; readonly source: "user" | "observed" | "ai-estimate" } | null;
  readonly onChange: (patch: Partial<FoodFormValue>) => void;
  readonly onNutrient: (key: NutrientKey, text: string) => void;
  readonly onQuantityStatus: (field: SizeField, invalid: boolean) => void;
  /** A camera scan of the barcode. The button exists only when a handler is given: no handler, no dead button. */
  readonly onScan?: () => void;
  /** A photo of the label or the pack. Same rule as `onScan`. */
  readonly onPhoto?: () => void;
}

const UNIT_KEYS: Readonly<Record<Unit, FoodsKey>> = { g: "unit.g", kg: "unit.kg", ml: "unit.ml", l: "unit.l", piece: "unit.piece", pack: "unit.pack" };

/** The fields of a food. It holds no state of its own: the editor owns the form, the draft and the saving. */
export function FoodForm({ form, version, problems, flagMissing, locale, priceOrigin, onChange, onNutrient, onQuantityStatus, onScan, onPhoto }: FoodFormProps) {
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

  return (
    <div className={styles["form"]}>
      <section className={styles["section"]} aria-labelledby="food-basics">
        <h2 id="food-basics" className={styles["sectionTitle"]}>
          {t("form.basics")}
        </h2>
        <div className={styles["pairs"]}>
          <Field label={t("form.name")} name="name" autoComplete="off" value={form.name} onChange={(event) => onChange({ name: event.target.value })} {...errorOf(problemOf("name"))} />
          <Field label={t("form.brand")} name="brand" autoComplete="off" value={form.brand} onChange={(event) => onChange({ brand: event.target.value })} />
          <div className={styles["inputRow"]}>
            <Field
              label={t("form.barcode")}
              name="barcode"
              inputMode="numeric"
              autoComplete="off"
              value={form.barcode}
              onChange={(event) => onChange({ barcode: event.target.value })}
              hint={t("form.barcodeHint")}
              {...errorOf(problemOf("barcode"))}
            />
            {onScan !== undefined && (
              <Button variant="tonal" onClick={onScan}>
                {t("form.scan")}
              </Button>
            )}
          </div>
          <SelectField
            label={t("form.basis")}
            value={form.basis}
            options={[
              { value: "g", label: t("basis.g") },
              { value: "ml", label: t("basis.ml") },
            ]}
            hint={t("form.basisHint")}
            onChange={(value) => {
              if (value !== "g" && value !== "ml") return;
              onQuantityStatus("piece", false);
              onQuantityStatus("pack", false);
              onQuantityStatus("price", false);
              onChange({ basis: value, piece: null, pack: null, pricePer: defaultPricePer(value) });
            }}
          />
        </div>
      </section>

      <section className={styles["section"]} aria-labelledby="food-nutrition">
        <div className={styles["spread"]}>
          <h2 id="food-nutrition" className={styles["sectionTitle"]}>
            {t(form.basis === "g" ? "form.nutrition.g" : "form.nutrition.ml")}
          </h2>
          {onPhoto !== undefined && (
            <Button variant="tonal" onClick={onPhoto}>
              {t("form.photo")}
            </Button>
          )}
        </div>
        <p className={styles["lead"]}>{t("form.nutritionHint")}</p>
        <div className={styles["grid"]}>
          {NUTRIENT_KEYS.map((key) => {
            const flagged = flagMissing.includes(key) && form.per100[key].trim() === "";
            const error = problemOf(key);
            return (
              <Field
                key={key}
                label={t(`nutrient.${key}`)}
                name={key}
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
        <Switch checked={form.confirmed} onChange={(confirmed) => onChange({ confirmed })}>
          {t("form.confirmed")}
        </Switch>
        <p className={styles["fieldHint"]}>{t(`source.${form.source}`)}</p>
      </section>

      <Disclosure title={t("form.sizes")}>
        <p className={styles["lead"]}>{t("form.sizesHint")}</p>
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
        {problemOf("piece") !== undefined && (
          <p className={styles["fieldError"]} role="alert">
            {problemOf("piece")}
          </p>
        )}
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
        {problemOf("pack") !== undefined && (
          <p className={styles["fieldError"]} role="alert">
            {problemOf("pack")}
          </p>
        )}
      </Disclosure>

      <Disclosure title={t("form.price")}>
        <Field
          label={t("form.priceAmount")}
          name="price"
          inputMode="decimal"
          autoComplete="off"
          value={form.priceAmount}
          onChange={(event) => onChange({ priceAmount: event.target.value })}
          hint={t("form.priceHint")}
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
            if (value !== null && value.amount > 0) onChange({ pricePer: { amount: value.amount, unit: value.unit } });
          }}
        />
        {priceOrigin !== null && form.priceAmount.trim() !== "" && <ProvenanceBadge provenance={priceOrigin.provenance} label={t(`price.${priceOrigin.source}`)} />}
      </Disclosure>

      <Disclosure title={t("form.more")}>
        <SelectField
          label={t("form.aisle")}
          value={form.aisle}
          options={[{ value: "", label: t("form.aisleNone") }, ...AISLES.map((aisle) => ({ value: aisle, label: t(`aisle.${aisle}`) }))]}
          onChange={(value) => {
            const aisle = AISLES.find((a): a is Aisle => a === value);
            onChange(aisle === undefined ? { aisle: "", aisleBy: null } : { aisle, aisleBy: "user" });
          }}
        />
        <TextAreaField label={t("form.description")} name="description" value={form.description} maxLength={500} onChange={(event) => onChange({ description: event.target.value })} {...errorOf(problemOf("description"))} />
        <p className={styles["fieldHint"]}>{t("form.descriptionHint")}</p>
      </Disclosure>
    </div>
  );
}

function errorOf(message: string | undefined): { readonly error: string } | Record<string, never> {
  return message === undefined ? {} : { error: message };
}
