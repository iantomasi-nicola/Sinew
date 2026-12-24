import type { OffError, OpenPrice } from "@sinew/data";
import { createPrice, createQuantity, observedPrices, priceViews, type Food, type ObservedPrice, type Price, type PriceViews, type StockMovement } from "@sinew/domain";
import { Button, buttonClassName, Facts, List, ListItem, Section, Sheet } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link } from "react-router";
import { useCatalog } from "../../../i18n/catalog";
import { fill, type Format } from "../../pantry/format";
import { CURRENCY, sanitizeLedger } from "../../pantry/kitchen";
import { fetchOpenPrices } from "../net";
import styles from "../Nutrition.module.css";
import { PRICE_MESSAGES, type PriceKey } from "./messages";

/** The median looks at the last five purchases, as the old Engine did (docs/DIFFERENTIAL.md, D-07). */
const MEDIAN_OVER = 5;
const SHOWN = 8;

/** The last and the median of what this person paid for one food. Worked out food by food, so an odd purchase of another food changes nothing here. */
function viewsOf(food: Food, movements: readonly StockMovement[]): PriceViews | null {
  const ledger = sanitizeLedger(movements).movements;
  const own = new Set(ledger.filter((m) => m.kind !== "reversal" && m.foodId === food.id).map((m) => m.id));
  const mine = ledger.filter((m) => (m.kind === "reversal" ? own.has(m.reverses) : own.has(m.id)));
  const histories = observedPrices(mine, new Map([[food.id, food]]));
  const history = histories.ok ? histories.value[0] : undefined;
  const views = history === undefined ? null : priceViews(history, MEDIAN_OVER);
  return views !== null && views.ok ? views.value : null;
}

/** A price somebody else paid, as a price of this food: for the package the source states, else the food's own. `null` when neither is known or the units differ. */
export function priceFromOpen(food: Food, open: OpenPrice): Price | null {
  const pack = open.pack ?? (food.packSize === null ? null : { amount: food.packSize.amount, unit: food.packSize.unit });
  if (pack === null) return null;
  const known = pack.unit === "g" || pack.unit === "kg" ? "g" : pack.unit === "ml" || pack.unit === "l" ? "ml" : null;
  if (known !== food.basis) return null;
  const per = createQuantity(pack.amount, pack.unit);
  const price = per.ok ? createPrice(open.money, per.value, "observed", open.day, false) : null;
  return price !== null && price.ok ? price.value : null;
}

type Search = { readonly state: "idle" | "searching" } | { readonly state: "failed"; readonly error: OffError } | { readonly state: "done"; readonly prices: readonly OpenPrice[] };

const errorKey = (error: OffError): PriceKey => (error.kind === "network" ? "price.error.network" : error.kind === "rate-limited" ? "price.error.rate-limited" : "price.error.other");

const samePrice = (a: Price | undefined, b: Price): boolean => a !== undefined && a.money.minor === b.money.minor && a.per.amount === b.per.amount && a.per.unit === b.per.unit;

interface Props {
  readonly food: Food;
  readonly price: Price | undefined;
  readonly movements: readonly StockMovement[];
  readonly format: Format;
  readonly onUse: (price: Price) => Promise<void>;
  readonly onClose: () => void;
}

/** One food: the price in use, what this person paid, and (only when asked) what other people paid. Every price is applied by a tap. */
export function PriceSheet({ food, price, movements, format, onUse, onClose }: Props) {
  const t = useCatalog(PRICE_MESSAGES);
  const views = useMemo(() => viewsOf(food, movements), [food, movements]);
  const [search, setSearch] = useState<Search>({ state: "idle" });

  const text = (p: Price): string => fill(t("price.per"), { money: format.money(p.money), quantity: p.per.amount === 1 ? format.unit(p.per.unit, 1) : format.quantity(p.per) });
  const use = (p: Price) =>
    samePrice(price, p) ? (
      <span className={styles["note"]}>{t("price.inUse")}</span>
    ) : (
      <Button variant="tonal" aria-label={fill(t("price.useLabel"), { price: text(p), food: food.name })} onClick={() => void onUse(p)}>
        {t("price.use")}
      </Button>
    );

  const look = async (barcode: string): Promise<void> => {
    setSearch({ state: "searching" });
    const answer = await fetchOpenPrices(barcode, CURRENCY);
    setSearch(answer.ok ? { state: "done", prices: answer.value.prices.slice(0, SHOWN) } : { state: "failed", error: answer.error });
  };

  /** Using an observed price is the person's own confirmation of it. */
  const confirmed = (o: ObservedPrice): Price => ({ ...o.price, confirmed: true });
  const observed = (label: string, o: ObservedPrice) => <ListItem title={text(o.price)} description={`${label} · ${format.day(o.day)}`} action={use(confirmed(o))} />;

  return (
    <Sheet title={food.name} {...(food.brand === null ? {} : { subtitle: food.brand })} closeLabel={t("price.close")} onClose={onClose}>
      <Section title={t("price.current")}>
        {price === undefined ? (
          <p className={styles["note"]}>{t("price.currentNone")}</p>
        ) : (
          <Facts items={[{ label: `${t(`price.source.${price.source}`)}${!price.confirmed && price.source !== "ai-estimate" ? `, ${t("price.unconfirmed")}` : ""} · ${format.day(price.asOf)}`, value: text(price) }]} />
        )}
      </Section>

      <Section title={t("price.yours")}>
        {views === null || views.last === null ? (
          <p className={styles["note"]}>{t("price.yoursNone")}</p>
        ) : (
          <List label={t("price.yours")}>
            {observed(t("price.last"), views.last)}
            {views.median !== null && views.sampleSize > 2 && views.median.movementId !== views.last.movementId && observed(fill(t("price.median"), { count: String(views.sampleSize) }), views.median)}
          </List>
        )}
      </Section>

      <Section title={t("price.open")} description={t("price.openLead")}>
        {food.barcode === null ? (
          <>
            <p className={styles["note"]}>{t("price.openNoBarcode")}</p>
            <Link className={buttonClassName("tonal")} to={`/foods/${food.id}`}>
              {t("price.openEdit")}
            </Link>
          </>
        ) : (
          search.state !== "done" && (
            <Button variant="tonal" busy={search.state === "searching"} onClick={() => void look(food.barcode ?? "")}>
              {t(search.state === "searching" ? "price.openSearching" : "price.openSearch")}
            </Button>
          )
        )}
        {search.state === "failed" && (
          <p className={styles["error"]} role="alert">
            {t(errorKey(search.error))}
          </p>
        )}
        {search.state === "done" && search.prices.length === 0 && <p className={styles["note"]}>{t("price.openNone")}</p>}
        {search.state === "done" && search.prices.length > 0 && (
          <>
            <p className={styles["note"]}>{t(search.prices.some((p) => priceFromOpen(food, p) !== null) ? "price.openUnconfirmed" : "price.openPack")}</p>
            <List label={t("price.open")}>
              {search.prices.map((open, index) => {
                const usable = priceFromOpen(food, open);
                const place = [open.shop ?? t("price.unknownShop"), [open.city, open.country].filter((x) => x !== null).join(", "), format.day(open.day), ...(open.discounted ? [t("price.discount")] : [])].filter((x) => x !== "");
                return <ListItem key={index} title={usable === null ? format.money(open.money) : text(usable)} description={place.join(" · ")} {...(usable === null ? {} : { action: use(usable) })} />;
              })}
            </List>
            <p className={styles["note"]}>
              <a href="https://prices.openfoodfacts.org" target="_blank" rel="noreferrer">
                {t("price.openCredit")}
              </a>
            </p>
          </>
        )}
      </Section>
    </Sheet>
  );
}
