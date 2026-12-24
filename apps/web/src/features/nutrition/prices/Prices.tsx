import { foodPriceToData, putRecord, removeRecord, type DataContext } from "@sinew/data";
import type { Food, Price } from "@sinew/domain";
import { Chip, EmptyState, ErrorState, List, ListBar, ListItem, PageHeader, Skeleton } from "@sinew/ui";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { priceIdFor } from "../../pantry/actions";
import { fill, useFormat } from "../../pantry/format";
import { DEFAULT_DAYS } from "../../pantry/kitchen";
import { useKitchen } from "../../pantry/useKitchen";
import { NoticeBar, useNotice } from "../Notice";
import { PRICE_MESSAGES } from "./messages";
import { PriceSheet } from "./PriceSheet";

/** `/meals/prices`: the price in use of every food, with what was really paid and what other people pay. */
export function Prices() {
  return <WithRuntime>{(runtime) => <Screen runtime={runtime} />}</WithRuntime>;
}

/** Writes the current price of a food, or takes it away. Resolves with the reason when it did not work. */
async function writePrice(ctx: DataContext, foodId: string, price: Price | undefined): Promise<string | null> {
  const id = priceIdFor(foodId);
  const key = { collection: "food_prices", id };
  const written = price === undefined ? await removeRecord(ctx, key) : await putRecord(ctx, key, foodPriceToData({ id, foodId, price }));
  if (written.ok) return null;
  return written.error.code === "invalid-record" ? written.error.reason : written.error.code;
}

function Screen({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(PRICE_MESSAGES);
  const format = useFormat();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const state = useKitchen(runtime, DEFAULT_DAYS);
  const [query, setQuery] = useState("");
  const [missingOnly, setMissingOnly] = useState(false);
  const [notice, setNotice] = useNotice();
  const ctx = runtime.data.ctx;
  const foods = useMemo(() => (state.status === "ready" ? [...state.data.foods].sort((a, b) => a.name.localeCompare(b.name)) : []), [state]);

  if (state.status === "failed") return <ErrorState title={format.t("loading.failed")}>{fill(format.t("loading.failedBody"), { message: state.message })}</ErrorState>;
  if (state.status === "loading") return <Skeleton height="12rem" />;
  const { prices } = state.kitchen;
  const needle = query.trim().toLowerCase();
  const shown = foods.filter((f) => `${f.name} ${f.brand ?? ""}`.toLowerCase().includes(needle) && (!missingOnly || !prices.has(f.id)));
  const open = foods.find((f) => f.id === params.get("sheet"));

  const use = async (food: Food, price: Price): Promise<void> => {
    const previous = prices.get(food.id);
    const failed = await writePrice(ctx, food.id, price);
    if (failed !== null) return setNotice({ text: fill(t("price.failed"), { reason: failed }), error: true });
    const undo = async (): Promise<void> => {
      const back = await writePrice(ctx, food.id, previous);
      setNotice(back === null ? { text: t("price.undone") } : { text: fill(t("price.failed"), { reason: back }), error: true });
    };
    setNotice({ text: fill(t("price.saved"), { food: food.name }), undo });
    void navigate("/meals/prices", { replace: true });
  };

  const describe = (price: Price | undefined): string => (price === undefined ? t("price.none") : `${t(`price.source.${price.source}`)} · ${format.day(price.asOf)}`);

  return (
    <>
      <PageHeader back={<BackLink to="/meals/spending">{t("price.back")}</BackLink>} title={t("price.title")} subtitle={t("price.lead")} />
      {foods.length === 0 ? (
        <EmptyState title={t("price.noFoods")}>{t("price.noFoodsBody")}</EmptyState>
      ) : (
        <>
          <ListBar
            search={{ label: t("price.search"), value: query, onChange: setQuery, name: "price-search" }}
            filters={{
              label: t("price.filters"),
              children: (
                <Chip selected={missingOnly} onToggle={() => setMissingOnly(!missingOnly)}>
                  {t("price.missingOnly")}
                </Chip>
              ),
            }}
            status={shown.length === 0 ? t("price.noMatch") : shown.length === 1 ? t("price.count.one") : fill(t("price.count"), { count: String(shown.length) })}
          />
          {shown.length > 0 && (
            <List label={t("price.title")}>
              {shown.map((food) => {
                const price = prices.get(food.id);
                return (
                  <ListItem
                    key={food.id}
                    title={<Link to={`?sheet=${food.id}`}>{food.name}</Link>}
                    description={describe(price)}
                    {...(price === undefined ? {} : { value: format.money(price.money), valueNote: fill("/ {quantity}", { quantity: price.per.amount === 1 ? format.unit(price.per.unit, 1) : format.quantity(price.per) }) })}
                  />
                );
              })}
            </List>
          )}
        </>
      )}
      {open !== undefined && <PriceSheet key={open.id} food={open} price={prices.get(open.id)} movements={state.data.movements} format={format} onUse={(price) => use(open, price)} onClose={() => void navigate("/meals/prices", { replace: true })} />}
      <NoticeBar notice={notice} undoLabel={t("price.undo")} />
    </>
  );
}
