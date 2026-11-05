import { referenceUrl, type FoodReference } from "@sinew/domain";
import { buttonClassName } from "@sinew/ui";
import { useCatalog } from "../../../i18n/catalog";
import { REFERENCE_MESSAGES } from "./messages";
import styles from "./ReferenceSource.module.css";

export interface ReferenceSourceProps {
  /** The record. `accessedAt` is the day it was read. */
  readonly reference: Pick<FoodReference, "provider" | "id" | "name" | "dataType"> & { readonly accessedAt: string };
  /** Say that the values are generic and the label wins. */
  readonly generic?: boolean;
}

/** Where the values of a food come from, in one place for the editor and the review: «USDA FoodData Central · reference table · «Yogurt, Greek, plain, nonfat» · fdcId 170903», the link to the record, and that it is a generic food. */
export function ReferenceSource({ reference, generic = false }: ReferenceSourceProps) {
  const t = useCatalog(REFERENCE_MESSAGES);
  const line = t("ref.line").replace("{provider}", t("ref.provider")).replace("{type}", t(`ref.type.${reference.dataType}`)).replace("{name}", reference.name).replace("{id}", reference.id);
  return (
    <div className={styles["source"]}>
      <p className={styles["line"]}>
        {line} <span className={styles["date"]}>{t("ref.accessed").replace("{date}", reference.accessedAt)}</span>
      </p>
      {generic && <p className={styles["line"]}>{t("ref.generic")}</p>}
      <a className={`${buttonClassName("text")} ${styles["link"]}`} href={referenceUrl(reference)} target="_blank" rel="noreferrer noopener">
        {t("ref.open")}
      </a>
    </div>
  );
}
