import { type AiAnswerError, type AiFailure, parseAiDish } from "@sinew/data";
import { dishFreeIntake, dishTotals, dishWithGrams, dishWithout, isIsoDate, type DishEstimate, type IsoDate, type Result } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Callout, Card, ErrorState, Field, List, ListItem, PageHeader, ProvenanceBadge, Section, SegmentedControl, Snackbar } from "@sinew/ui";
import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { useLocale } from "../../../i18n/LocaleProvider";
import { Icon } from "../../../icons/Icon";
import { AI_KEYS_PATH } from "../../ai/keys-paths";
import { KeyFixLink } from "../../ai/KeyFixLink";
import { useAiClient } from "../../ai/AiClientContext";
import { askHedged, photoReaders } from "../../ai/ask";
import { aiErrorKey, AI_MESSAGES } from "../../ai/messages";
import { logOther } from "../../mealplan/actions";
import capture from "../capture/Capture.module.css";
import { useCaptureEnv } from "../capture/env";
import type { PreparedImage } from "../capture/photo";
import { localIsoDate } from "../lib/numbers";
import styles from "./Dish.module.css";
import { DISH_MESSAGES } from "./messages";
import { dishRequest } from "./prompt";

const SLOTS = ["breakfast", "lunch", "dinner", "snack"] as const;
type Slot = (typeof SLOTS)[number];

/** The meal a time of day usually is, as the first guess (the person can change it with one tap). */
export function slotAt(hour: number): Slot {
  if (hour < 10) return "breakfast";
  if (hour < 15) return "lunch";
  if (hour < 18) return "snack";
  return "dinner";
}

const OVERLOADED = new Set(["server", "rate-limited", "timeout", "network"]);

/**
 * `/foods/dish` — a plate from a photo. The photo is reduced on the device and kept only in memory; the AI (the person's own key) proposes
 * the items of the plate with grams and energy, ALL of it an estimate and always shown as such. Nothing is saved until the person
 * has looked at the items (grams can be corrected, items removed) and confirms: then it is ONE free-energy entry marked «estimated».
 * `?day=` and `?slot=` say where it goes (the plan's «I ate something else» sends them); without them it is today, at the meal the hour suggests.
 */
export function DishPage() {
  const t = useCatalog(DISH_MESSAGES);
  const [params] = useSearchParams();
  const day = params.get("day");
  const back = day !== null && isIsoDate(day) ? `/meals?view=day&date=${day}` : "/meals?view=day";
  return (
    <>
      <PageHeader back={<BackLink to={back}>{t("back")}</BackLink>} title={t("title")} subtitle={t("lead")} />
      <div className={capture["column"]}>
        <WithRuntime>{(runtime) => <DishFlow runtime={runtime} back={back} />}</WithRuntime>
      </div>
    </>
  );
}

type Phase = { readonly kind: "collect" } | { readonly kind: "sending" } | { readonly kind: "failed"; readonly text: string; readonly fix?: true } | { readonly kind: "review"; readonly estimate: DishEstimate };

function DishFlow({ runtime, back }: { readonly runtime: AppRuntime; readonly back: string }) {
  const t = useCatalog(DISH_MESSAGES);
  const ta = useCatalog(AI_MESSAGES);
  const { locale } = useLocale();
  const env = useCaptureEnv();
  const client = useAiClient(runtime);
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const now = runtime.data.ctx.now();
  const dayParam = params.get("day");
  const day: IsoDate = dayParam !== null && isIsoDate(dayParam) ? dayParam : (localIsoDate(now) as IsoDate);
  const slotParam = params.get("slot");
  const [slot, setSlot] = useState<string>(slotParam !== null && slotParam !== "" ? slotParam : slotAt(new Date(now).getHours()));
  const [photo, setPhoto] = useState<PreparedImage | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "collect" });
  const [key, setKey] = useState<"checking" | "yes" | "no">("checking");
  const [preparing, setPreparing] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [note, setNote] = useState<{ readonly text: string; readonly error: boolean } | null>(null);
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const gallery = useRef<HTMLInputElement>(null);
  const stopper = useRef<AbortController | null>(null);

  useEffect(() => {
    let alive = true;
    void client.services().then((services) => alive && setKey(services.length > 0 ? "yes" : "no"));
    return () => {
      alive = false;
    };
  }, [client]);
  useEffect(() => () => stopper.current?.abort(), []);
  useEffect(() => {
    if (phase.kind !== "sending") return;
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [phase.kind]);

  const pick = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file === undefined) return;
    setNote(null);
    setPreparing(true);
    void env.preparePhoto(file).then((prepared) => {
      setPreparing(false);
      if (!prepared.ok) return setNote({ text: t("unreadable"), error: true });
      setPhoto(prepared.value);
    });
  };

  const estimate = async (): Promise<void> => {
    if (photo === null) return;
    setNote(null);
    if (!env.isOnline()) return setNote({ text: t("offline"), error: true });
    const controller = new AbortController();
    stopper.current = controller;
    setSeconds(0);
    setPhase({ kind: "sending" });
    const request = dishRequest([{ mime: "image/jpeg", base64: photo.base64 }], controller.signal);
    const asked = await askHedged(client, await photoReaders(client), request, (text): Result<DishEstimate, AiAnswerError> => parseAiDish(text), { signal: controller.signal });
    if (stopper.current !== controller) return;
    stopper.current = null;
    if (!asked.ok) return fail(asked.error);
    setName(asked.value.value.name);
    setPhase({ kind: "review", estimate: asked.value.value });
  };

  const fail = (failure: AiFailure): void => {
    if (failure.error.kind === "aborted") {
      setNote({ text: t("cancelled"), error: false });
      return setPhase({ kind: "collect" });
    }
    setPhase({ kind: "failed", text: OVERLOADED.has(failure.error.kind) ? t("overloaded") : ta(aiErrorKey(failure.error)), ...(failure.error.kind === "auth" ? { fix: true as const } : {}) });
  };

  const save = async (current: DishEstimate): Promise<void> => {
    const free = dishFreeIntake(current, name);
    if (!free.ok) return setNote({ text: t("zero"), error: true });
    setSaving(true);
    const logged = await logOther(runtime.data.ctx, { day, slot, meal: { kind: "free", free: free.value } }, new Map());
    setSaving(false);
    if (!logged.ok) return setNote({ text: t("saveFailed"), error: true });
    void navigate(`/meals?view=day&date=${day}`);
  };

  const slotLabel = (value: string): string => (SLOTS.includes(value as Slot) ? t(`slot.${value as Slot}`) : value);
  const slots = SLOTS.includes(slot as Slot) ? [...SLOTS] : [...SLOTS, slot];

  if (phase.kind === "sending") {
    return (
      <Card>
        <div className={capture["progress"]} aria-hidden="true" />
        <p className={capture["note"]} role="status">
          {t("sending").replace("{n}", String(seconds))}
        </p>
        <ActionBar
          secondary={
            <Button variant="tonal" onClick={() => stopper.current?.abort()}>
              {t("cancel")}
            </Button>
          }
        />
      </Card>
    );
  }

  if (phase.kind === "failed") {
    return (
      <>
        <ErrorState title={t("failedTitle")} {...(phase.fix === undefined ? {} : { action: <KeyFixLink to={AI_KEYS_PATH} /> })}>{phase.text}</ErrorState>
        <ActionBar
          sticky
          primary={<Button onClick={() => void estimate()}>{t("retry")}</Button>}
          secondary={
            <Link className={buttonClassName("tonal")} to={`${back}&sheet=other`}>
              {t("manual")}
            </Link>
          }
          tertiary={
            <Button variant="text" onClick={() => setPhase({ kind: "collect" })}>
              {t("change")}
            </Button>
          }
        />
      </>
    );
  }

  if (phase.kind === "review") {
    return (
      <Review
        estimate={phase.estimate}
        name={name}
        onName={setName}
        slot={slot}
        slots={slots}
        slotLabel={slotLabel}
        onSlot={setSlot}
        saving={saving}
        onChange={(next) => setPhase({ kind: "review", estimate: next })}
        onSave={() => void save(phase.estimate)}
        onDiscard={() => {
          setPhoto(null);
          setPhase({ kind: "collect" });
        }}
        note={note}
        onDismiss={() => setNote(null)}
        locale={locale}
      />
    );
  }

  return (
    <>
      {photo === null ? (
        <Card level="container">
          <Button variant="tonal" disabled={preparing} onClick={() => gallery.current?.click()}>
            <Icon name="camera" />
            {t("shoot")}
          </Button>
        </Card>
      ) : (
        <>
          <img className={styles["photo"]} src={photo.thumb} alt={t("photoAlt")} />
          <Button variant="text" onClick={() => gallery.current?.click()}>
            {t("change")}
          </Button>
        </>
      )}
      {key === "no" && (
        <Card level="container" role="status">
          <h2 className={capture["cardTitle"]}>{t("noKeyTitle")}</h2>
          <p className={capture["note"]}>{t("noKeyBody")}</p>
          <Link to={AI_KEYS_PATH} className={buttonClassName("tonal")}>
            {t("noKeyLink")}
          </Link>
        </Card>
      )}
      <input ref={gallery} className={capture["fileInput"]} type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true" data-testid="dish-photo" onChange={pick} />
      <ActionBar sticky primary={<Button disabled={photo === null || key !== "yes"} onClick={() => void estimate()}>{t("estimate")}</Button>} />
      <p className={capture["note"]}>{t("noSave")}</p>
      {note !== null && (
        <Snackbar error={note.error} action={<Button variant="text" onClick={() => setNote(null)}>{t("cancel")}</Button>}>
          {note.text}
        </Snackbar>
      )}
    </>
  );
}

interface ReviewProps {
  readonly estimate: DishEstimate;
  readonly name: string;
  readonly onName: (name: string) => void;
  readonly slot: string;
  readonly slots: readonly string[];
  readonly slotLabel: (slot: string) => string;
  readonly onSlot: (slot: string) => void;
  readonly saving: boolean;
  readonly onChange: (next: DishEstimate) => void;
  readonly onSave: () => void;
  readonly onDiscard: () => void;
  readonly note: { readonly text: string; readonly error: boolean } | null;
  readonly onDismiss: () => void;
  readonly locale: string;
}

/** The estimate, to be looked at: every item with grams that can be corrected, the total, and one «save as estimate». */
function Review({ estimate, name, onName, slot, slots, slotLabel, onSlot, saving, onChange, onSave, onDiscard, note, onDismiss, locale }: ReviewProps) {
  const t = useCatalog(DISH_MESSAGES);
  const number = useMemo(() => new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }), [locale]);
  const totals = dishTotals(estimate.items);
  const [typed, setTyped] = useState<Readonly<Record<number, string>>>({});
  const macro = (v: number | null): string => (v === null ? t("macroUnknown") : number.format(v));
  const edit = (index: number, text: string): void => {
    setTyped((current) => ({ ...current, [index]: text }));
    const grams = Number(text.trim().replace(",", "."));
    if (text.trim() === "" || !Number.isFinite(grams)) return;
    const next = dishWithGrams(estimate, index, grams);
    if (next.ok) onChange(next.value);
  };
  const noEnergy = Math.round(totals.kcal) <= 0;
  return (
    <>
      <Callout>{t("estimatedNote")}</Callout>
      <div className={styles["badges"]}>
        <ProvenanceBadge provenance="estimated" label={t("estimated")} />
        <span className={capture["note"]}>{t(`confidence.${estimate.confidence}`)}</span>
      </div>
      {estimate.reason !== "" && <p className={capture["note"]}>{estimate.reason}</p>}
      <Section title={t("items")}>
        <List label={t("items")}>
          {estimate.items.map((item, index) => (
            <ListItem
              key={`${index}-${item.name}`}
              title={item.name}
              description={`${number.format(item.kcal)} kcal · ${t("macros").replace("{p}", macro(item.protein)).replace("{c}", macro(item.carbs)).replace("{f}", macro(item.fat))}`}
            >
              <div className={styles["item"]}>
                <Field
                  className={styles["grams"] ?? ""}
                  label={t("grams").replace("{name}", item.name)}
                  inputMode="decimal"
                  autoComplete="off"
                  value={typed[index] ?? String(Math.round(item.grams))}
                  onChange={(event) => edit(index, event.target.value)}
                />
                {estimate.items.length > 1 && (
                  <Button
                    variant="text"
                    aria-label={t("remove").replace("{name}", item.name)}
                    onClick={() => {
                      const next = dishWithout(estimate, index);
                      if (next.ok) {
                        setTyped({});
                        onChange(next.value);
                      }
                    }}
                  >
                    {t("removeShort")}
                  </Button>
                )}
              </div>
            </ListItem>
          ))}
        </List>
      </Section>
      <Card aria-label={t("total")}>
        <p className={capture["cardTitle"]}>
          {t("total")}: {number.format(totals.kcal)} kcal
        </p>
        <p className={capture["note"]}>{t("macros").replace("{p}", macro(totals.protein)).replace("{c}", macro(totals.carbs)).replace("{f}", macro(totals.fat))}</p>
      </Card>
      <Field label={t("name")} value={name} maxLength={120} autoComplete="off" onChange={(event) => onName(event.target.value)} />
      <SegmentedControl layout="fill" label={t("slot")} value={slot} options={slots.map((s) => ({ value: s, label: slotLabel(s) }))} onChange={onSlot} />
      <ActionBar
        sticky
        primary={
          <Button busy={saving} disabled={noEnergy || name.trim() === ""} onClick={onSave}>
            {t("save")}
          </Button>
        }
        tertiary={
          <Button variant="text" onClick={onDiscard}>
            {t("discard")}
          </Button>
        }
      />
      {note !== null && (
        <Snackbar error={note.error} action={<Button variant="text" onClick={onDismiss}>{t("cancel")}</Button>}>
          {note.text}
        </Snackbar>
      )}
    </>
  );
}
