import { commitRecords, type StoredRecord } from "@sinew/data";
import { findDuplicates, normalizeName, type Food } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Card, Chevron, EmptyState, List, ListBar, ListItem, PageHeader, Skeleton, VisuallyHidden } from "@sinew/ui";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCollection } from "../../data/useCollection";
import { useCatalog } from "../../i18n/catalog";
import { CollectionGate } from "./components/controls";
import styles from "./Foods.module.css";
import { planMerge, type MergePlan } from "./lib/merge";
import { readFoods } from "./lib/records";
import { matchesFood } from "./lib/search";
import { FOODS_MESSAGES } from "./messages";
import { MERGE_MESSAGES } from "./merge-messages";
import { usePhotoService } from "./photo/PhotoScope";
import { PhotoScope } from "./photo/PhotoScope";

/** The collections the preview names one by one; the rest are counted together. */
const NAMED = ["planned_consumption", "meal_log", "stock_movements", "recipes"] as const;
const MAX_LISTED = 20;

/**
 * `/foods/:id/merge` (pick the duplicate) and `/foods/:id/merge?with=:other` (preview and confirm): two foods that are the same thing
 * twice become one (SNW-337). Never automatic; one write; «Undo» on the list afterwards.
 */
export function MergePage({ id }: { readonly id: string }) {
  const t = useCatalog(MERGE_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to={`/foods/${id}`}>{t("back")}</BackLink>} title={t("title")} />
      <WithRuntime>{(runtime) => <MergeLoader runtime={runtime} id={id} />}</WithRuntime>
    </>
  );
}

function MergeLoader({ runtime, id }: { readonly runtime: AppRuntime; readonly id: string }) {
  const t = useCatalog(FOODS_MESSAGES);
  const state = useCollection(runtime, "foods");
  return (
    <PhotoScope runtime={runtime}>
      <CollectionGate state={state}>
        {(records) => {
          const foods = readFoods(records).items;
          const keep = foods.find((f) => f.id === id);
          if (keep === undefined) {
            return (
              <EmptyState title={t("edit.notFoundTitle")} action={<Link to="/foods" className={buttonClassName("tonal")}>{t("edit.back")}</Link>}>
                {t("edit.notFoundBody")}
              </EmptyState>
            );
          }
          return <MergeBody runtime={runtime} keep={keep} foods={foods} />;
        }}
      </CollectionGate>
    </PhotoScope>
  );
}

function MergeBody({ runtime, keep, foods }: { readonly runtime: AppRuntime; readonly keep: Food; readonly foods: readonly Food[] }) {
  const [params] = useSearchParams();
  const otherId = params.get("with");
  const drop = otherId === null || otherId === keep.id ? undefined : foods.find((f) => f.id === otherId);
  return drop === undefined ? <Picker keep={keep} foods={foods} /> : <Preview runtime={runtime} keep={keep} drop={drop} />;
}

function Picker({ keep, foods }: { readonly keep: Food; readonly foods: readonly Food[] }) {
  const t = useCatalog(MERGE_MESSAGES);
  const [query, setQuery] = useState("");
  // Same barcode, same name or same values (the domain's rule), then the foods whose name holds this one's or the other way round («Riso» and «Riso integrale»).
  const likely = useMemo(() => {
    const matches = findDuplicates(keep, foods).map((m) => m.food);
    const known = new Set(matches.map((f) => f.id));
    const own = normalizeName(keep.name);
    const close = foods.filter((f) => {
      const other = normalizeName(f.name);
      return f.id !== keep.id && !known.has(f.id) && own !== "" && other !== "" && (other.includes(own) || own.includes(other));
    });
    return [...matches, ...close];
  }, [keep, foods]);
  const shown: readonly Food[] = useMemo(() => {
    if (query.trim() === "") return likely;
    return foods.filter((f) => f.id !== keep.id && matchesFood(f, query)).slice(0, MAX_LISTED);
  }, [query, likely, foods, keep.id]);
  return (
    <div className={`${styles["stack"]} ${styles["column"]}`}>
      <p className={styles["lead"]}>{t("lead").replaceAll("{name}", keep.name)}</p>
      <ListBar search={{ label: t("search"), value: query, onChange: setQuery }} status={query.trim() === "" ? t("suggested") : undefined} />
      {shown.length === 0 ? (
        <p className={styles["lead"]}>{query.trim() === "" ? t("noCandidates") : t("none")}</p>
      ) : (
        <List label={t("suggested")}>
          {shown.map((food) => (
            <ListItem key={food.id} title={<Link to={`/foods/${keep.id}/merge?with=${food.id}`}>{food.name}</Link>} description={food.brand ?? undefined} action={<Chevron />} />
          ))}
        </List>
      )}
    </div>
  );
}

type Reading = { readonly status: "loading" } | { readonly status: "ready"; readonly plan: MergePlan; readonly keepsOwn: boolean };

function Preview({ runtime, keep, drop }: { readonly runtime: AppRuntime; readonly keep: Food; readonly drop: Food }) {
  const t = useCatalog(MERGE_MESSAGES);
  const navigate = useNavigate();
  const photos = usePhotoService();
  const [reading, setReading] = useState<Reading>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    void runtime.data.store.allRecords().then((records: readonly StoredRecord[]) => {
      if (!current) return;
      const plan = planMerge(records, keep.id, drop.id);
      const keepsOwn = plan.removes.some((r) => r.collection === "food_prices" || r.collection === "food_micros");
      setReading({ status: "ready", plan, keepsOwn });
    });
    return () => {
      current = false;
    };
  }, [runtime, keep.id, drop.id]);

  async function merge(plan: MergePlan): Promise<void> {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    const done = await commitRecords(runtime.data.ctx, { puts: plan.puts, removes: plan.removes });
    if (!done.ok) {
      setFailed(true);
      setBusy(false);
      return;
    }
    // The duplicate's own picture leaves the cloud after a grace period, so that «Undo» brings it back.
    if (drop.photo?.source === "own") await photos?.discard(drop.photo.path);
    void navigate("/foods", { state: { kind: "merged", name: keep.name, undo: plan.undo } });
  }

  if (reading.status === "loading") {
    return (
      <div className={styles["stack"]} role="status">
        <Skeleton height="6rem" />
        <VisuallyHidden>{t("loading")}</VisuallyHidden>
      </div>
    );
  }
  const { plan, keepsOwn } = reading;
  const other = Object.entries(plan.moved).filter(([collection]) => !(NAMED as readonly string[]).includes(collection)).reduce((sum, [, n]) => sum + n, 0);
  const lines = [...NAMED.map((c) => [`moved.${c}`, plan.moved[c] ?? 0] as const), ["moved.rest", other] as const].filter(([, n]) => n > 0);
  return (
    <div className={`${styles["stack"]} ${styles["column"]}`}>
      <Card aria-label={t("previewTitle")}>
        <p className={styles["plain"]}>{t("stays").replace("{name}", keep.name)}</p>
        <p className={styles["plain"]}>{t("goes").replace("{name}", drop.name)}</p>
        {lines.length === 0 ? (
          <p className={styles["fieldHint"]}>{t("nothing")}</p>
        ) : (
          <>
            <p className={styles["fieldHint"]}>{t("moves").replace("{name}", keep.name)}</p>
            <ul className={styles["plainList"]}>
              {lines.map(([key, n]) => (
                <li key={key}>{t(key as "moved.recipes").replace("{n}", String(n))}</li>
              ))}
            </ul>
          </>
        )}
        {keepsOwn && <p className={styles["fieldHint"]}>{t("keepsPrice").replace("{name}", keep.name)}</p>}
        <p className={styles["fieldHint"]}>{t("undoHint")}</p>
      </Card>
      {failed && (
        <p className={`${styles["notice"]} ${styles["problem"]}`} role="alert">
          <span className={styles["noticeText"]}>{t("failed")}</span>
        </p>
      )}
      <ActionBar
        sticky
        primary={
          <Button busy={busy} onClick={() => void merge(plan)}>
            {t("confirm")}
          </Button>
        }
        secondary={
          <Link to={`/foods/${keep.id}/merge`} replace className={buttonClassName("tonal")}>
            {t("cancel")}
          </Link>
        }
      />
    </div>
  );
}
