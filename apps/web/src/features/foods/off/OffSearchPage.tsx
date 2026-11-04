import type { OffError } from "@sinew/data";
import { normalizeBarcode, offToFoodInput, type OffProduct } from "@sinew/domain";
import { Button, buttonClassName, EmptyState, ErrorState, Field, List, ListItem, PageHeader, Skeleton, VisuallyHidden } from "@sinew/ui";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { BackLink } from "../../../components/BackLink";
import { Chevron } from "../../../components/Chevron";
import styles from "../Foods.module.css";
import { nutritionLine, pluralOf } from "../lib/numbers";
import { FOODS_MESSAGES, type FoodsKey } from "../messages";
import { useOffSearch } from "./hooks";
import { classifyOffQuery } from "./query";

const ERROR_KEY: Readonly<Record<OffError["kind"], FoodsKey>> = {
  network: "off.error.network",
  "not-found": "off.error.notFound",
  "rate-limited": "off.error.rateLimited",
  server: "off.error.server",
  http: "off.error.http",
  "invalid-json": "off.error.unexpected",
  "invalid-payload": "off.error.unexpected",
};

/** Open Food Facts credit: its data is under the ODbL licence, which asks for attribution. */
export function OffAttribution() {
  const t = useCatalog(FOODS_MESSAGES);
  return <p className={styles["attribution"]}>{t("off.attribution")}</p>;
}

/** `/foods/off?q=…`: search by name, or by a barcode typed here. A camera scan will arrive at `/foods/off/:code`, the same place a result opens. */
export function OffSearchPage() {
  const t = useCatalog(FOODS_MESSAGES);
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const [text, setText] = useState(q);
  const query = classifyOffQuery(q);
  const { state, retry } = useOffSearch(query);

  function submit(): void {
    const next = new URLSearchParams(params);
    if (text.trim() === "") next.delete("q");
    else next.set("q", text.trim());
    setParams(next, { replace: true });
  }

  return (
    <>
      <PageHeader back={<BackLink to="/foods">{t("nav.foods")}</BackLink>} title={t("off.title")} />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <Field
          label={t("off.search")}
          name="q"
          type="search"
          autoComplete="off"
          enterKeyHint="search"
          value={text}
          onChange={(event) => setText(event.target.value)}
          hint={t("off.searchHint")}
          action={<Button onClick={submit}>{t("off.go")}</Button>}
        />
      </form>
      <Results query={query} state={state} retry={retry} />
      <OffAttribution />
    </>
  );
}

function Results({ query, state, retry }: { readonly query: ReturnType<typeof classifyOffQuery>; readonly state: ReturnType<typeof useOffSearch>["state"]; readonly retry: () => void }) {
  const t = useCatalog(FOODS_MESSAGES);
  const { locale } = useLocale();

  if (query.kind === "empty") return <EmptyState title={t("off.idleTitle")}>{t("off.idleBody")}</EmptyState>;
  if (query.kind === "bad-barcode") return <ErrorState title={t("off.badBarcodeTitle")}>{t(`off.bad.${query.reason}`)}</ErrorState>;
  if (state.status === "idle" || state.status === "loading") {
    return (
      <div className={styles["stack"]} role="status">
        <Skeleton height="3.5rem" />
        <Skeleton height="3.5rem" />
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
            query.kind === "barcode" ? (
              <Link to={`/foods/new?barcode=${query.code}`} className={buttonClassName("tonal")}>
                {t("off.createByHand")}
              </Link>
            ) : undefined
          }
        >
          {t("off.notFoundBody")}
        </EmptyState>
      );
    }
    return (
      <ErrorState title={t(ERROR_KEY[state.error.kind])} action={<Button onClick={retry}>{t("off.retry")}</Button>}>
        {state.error.kind === "network" ? t("off.error.networkBody") : state.error.message}
      </ErrorState>
    );
  }

  const importable = state.value.products.flatMap((product) => {
    const code = normalizeBarcode(product.code);
    const mapped = code.ok ? offToFoodInput(product, "preview") : null;
    return code.ok && mapped !== null && mapped.ok ? [{ product, code: code.value, per100: mapped.value.input.per100, complete: mapped.value.input.confirmed === true }] : [];
  });
  const hidden = state.value.products.length - importable.length + state.value.skipped;
  if (importable.length === 0) {
    return (
      <EmptyState title={t("off.noResultsTitle")}>
        {t("off.noResultsBody")}
        {hidden > 0 && ` ${t("off.hidden").replace("{n}", String(hidden))}`}
      </EmptyState>
    );
  }
  return (
    <>
      {state.stale && (
        <p className={`${styles["notice"]} ${styles["warning"]}`} role="status">
          <span className={styles["noticeText"]}>{t("off.stale")}</span>
        </p>
      )}
      <p className={styles["lead"]} role="status">
        {t(`off.count.${pluralOf(importable.length, locale)}`).replace("{n}", String(importable.length))}
      </p>
      <List>
        {importable.map(({ product, code, per100, complete }) => (
          <ResultRow key={code} product={product} code={code} per100={per100} complete={complete} locale={locale} />
        ))}
      </List>
      {hidden > 0 && <p className={styles["fieldHint"]}>{t("off.hidden").replace("{n}", String(hidden))}</p>}
    </>
  );
}

function ResultRow({ product, code, per100, complete, locale }: { readonly product: OffProduct; readonly code: string; readonly per100: Parameters<typeof nutritionLine>[0]; readonly complete: boolean; readonly locale: string }) {
  const t = useCatalog(FOODS_MESSAGES);
  return (
    <ListItem
      title={<Link to={`/foods/off/${code}`}>{product.name}</Link>}
      description={
        <>
          {product.brand !== null && <span>{product.brand}</span>}
          <span className={styles["numbers"]}>{nutritionLine(per100, locale, "?")}</span>
        </>
      }
      valueNote={complete ? <span className={styles["numbers"]}>{code}</span> : <span className={styles["tag"]}>{t("off.incomplete")}</span>}
      action={<Chevron />}
    />
  );
}
