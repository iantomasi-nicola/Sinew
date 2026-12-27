import type { NutrientKey, OffProduct } from "@sinew/domain";
import { Button, Disclosure, List, ListItem } from "@sinew/ui";
import { useState } from "react";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import capture from "../capture/Capture.module.css";
import { formatAmount } from "../lib/numbers";
import { FOODS_MESSAGES } from "../messages";
import { useOffClient } from "../off/OffClientContext";
import { compareWithOffProducts, type OffComparison } from "../reference/offcompare";
import { FILL_MESSAGES } from "./messages";

type State = { readonly kind: "idle" } | { readonly kind: "asking" } | { readonly kind: "done"; readonly rows: readonly OffComparison[] } | { readonly kind: "failed" };

/**
 * Under the values of a generic record: the mean of similar Open Food Facts products, asked for only when the person opens
 * and taps it, with a flag where the two sources are far apart (SNW-722). It changes nothing: it only says where to look at the pack.
 */
export function OffCompare({ name, per100 }: { readonly name: string; readonly per100: Readonly<Partial<Record<NutrientKey, number>>> }) {
  const t = useCatalog(FILL_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const off = useOffClient();
  const { locale } = useLocale();
  const [state, setState] = useState<State>({ kind: "idle" });

  async function compare(): Promise<void> {
    setState({ kind: "asking" });
    const answer = await off.search(name, locale);
    if (!answer.ok) return setState({ kind: "failed" });
    const products: readonly OffProduct[] = answer.value.data.products;
    setState({ kind: "done", rows: compareWithOffProducts(per100, products) });
  }

  return (
    <Disclosure title={t("cmp.title")}>
      <p className={capture["note"]}>{t("cmp.body")}</p>
      {state.kind !== "done" && (
        <Button variant="tonal" busy={state.kind === "asking"} onClick={() => void compare()}>
          {t("cmp.go")}
        </Button>
      )}
      {state.kind === "failed" && (
        <p className={capture["note"]} role="alert">
          {t("cmp.failed")}
        </p>
      )}
      {state.kind === "done" && state.rows.length === 0 && <p className={capture["note"]}>{t("cmp.none")}</p>}
      {state.kind === "done" && state.rows.length > 0 && (
        <List label={t("cmp.title")}>
          {state.rows.map((row) => (
            <ListItem
              key={row.field}
              title={tf(`nutrient.${row.field}`)}
              description={t("cmp.row").replace("{usda}", formatAmount(row.usda, locale, 2)).replace("{off}", formatAmount(row.off, locale, 2)).replace("{n}", String(row.count))}
              {...(row.flagged ? { children: <p className={capture["note"]}>{t("cmp.gap")}</p> } : {})}
            />
          ))}
        </List>
      )}
    </Disclosure>
  );
}
