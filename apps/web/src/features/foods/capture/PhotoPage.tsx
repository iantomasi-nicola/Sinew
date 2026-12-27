import { parseAiPhotoFood, type AiAnswerError, type AiFailure } from "@sinew/data";
import { foodAiContext, ok, type Result } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Card, ErrorState, List, ListItem, PageHeader, Section, Select, SegmentedControl, Snackbar } from "@sinew/ui";
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ChangeEvent, type DragEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { Icon } from "../../../icons/Icon";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { askHedged, photoReaders } from "../../ai/ask";
import { useAiClient } from "../../ai/AiClientContext";
import { aiErrorKey, AI_MESSAGES } from "../../ai/messages";
import { AI_KEYS_PATH } from "../../ai/keys-paths";
import { KeyFixLink } from "../../ai/KeyFixLink";
import { localIsoDate, pluralOf } from "../lib/numbers";
import styles from "./Capture.module.css";
import { CameraView } from "./CameraView";
import { judgeScan } from "./decode";
import { draftFromForm } from "./draft";
import { Lookup } from "./Lookup";
import { useCaptureEnv } from "./env";
import { CAPTURE_MESSAGES } from "./messages";
import { FOODS_PATH, hasEntry, readEntry, readMode, REVIEW_PATH, type CaptureEntry } from "./nav";
import { PHOTO_KINDS, type PhotoKind, type PreparedPhoto } from "./photo";
import { photoRequest } from "./photo-prompt";
import { TypeCode } from "./TypeCode";
import { useLocale } from "../../../i18n/LocaleProvider";

/** Photos of one product at most: front, back, label, and a spare. More only costs time and money. */
export const MAX_PHOTOS = 4;

/** After this many seconds the screen says the first model is slow and a second one is helping. */
const SLOW_AFTER_S = 6;

/**
 * `/foods/photo`: the one way in to capture a product, with three clear modes: the BAR CODE (the live camera reads it by
 * itself; or type it), the LABEL (the nutrition table: the AI reads the values) and the PRODUCT (the front of the pack: the
 * AI recognises it and estimates the rest). Photos of any kind can be mixed; each one is reduced on the device and a bar code
 * in it is decoded there, free and offline: a valid code goes to Open Food Facts first. The AI result always opens the review.
 * Photos are not saved, except while the connection is down: then they wait on the device and go out as soon as it is back.
 */
export function PhotoPage() {
  const t = useCatalog(CAPTURE_MESSAGES);
  const state = useLocation().state as unknown;
  const entry = useMemo(() => readEntry(state), [state]);
  const mode = useMemo(() => readMode(state), [state]);
  // Opened from the list of foods (or by address) there is no form to go back to.
  const fromForm = hasEntry(state);
  return (
    <>
      <PageHeader back={fromForm ? <BackLink to={entry.from}>{t("photo.back")}</BackLink> : <BackLink to={FOODS_PATH}>{t("photo.backFoods")}</BackLink>} title={t("photo.title")} subtitle={t("photo.lead")} />
      <div className={styles["column"]}>
        <WithRuntime>{(runtime) => <PhotoFlow runtime={runtime} entry={entry} initialMode={mode} />}</WithRuntime>
      </div>
    </>
  );
}

type Phase =
  | { readonly kind: "collect" }
  | { readonly kind: "sending" }
  | { readonly kind: "waiting"; readonly kept: boolean }
  | { readonly kind: "failed"; readonly text: string; readonly fix?: true };

type Key = "checking" | "yes" | "no";

/** What the last action said, in the snackbar: a stop or a skipped picture is news, not a failure of the screen. */
type Outcome = { readonly text: string; readonly error: boolean };

/** The first valid product code decoded on the device in any of the photos. */
export function scannedCode(photos: readonly PreparedPhoto[]): { readonly gtin: string; readonly text: string; readonly format: string } | null {
  for (const photo of photos) {
    if (photo.scan === null) continue;
    const verdict = judgeScan(photo.scan);
    if (verdict.kind === "gtin") return { gtin: verdict.gtin, text: photo.scan.text, format: photo.scan.format };
  }
  return null;
}

/**
 * What the one main button does: search a code that was typed; otherwise read the label if there is a photo of one, else
 * recognise the product if there is a photo of it; with nothing yet, what the chosen mode is for.
 */
export function goalOf(mode: PhotoKind, photos: readonly PreparedPhoto[], typed: boolean): PhotoKind {
  if (typed && mode === "barcode") return "barcode";
  if (photos.some((p) => p.kind === "label")) return "label";
  if (photos.some((p) => p.kind === "product")) return "product";
  return mode;
}

/** The kinds of error that mean «the service is overloaded or not answering»: the screen says so in plain words. */
const OVERLOADED = new Set(["server", "rate-limited", "timeout", "network"]);

function PhotoFlow({ runtime, entry, initialMode }: { readonly runtime: AppRuntime; readonly entry: CaptureEntry; readonly initialMode: PhotoKind }) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const ta = useCatalog(AI_MESSAGES);
  const { locale } = useLocale();
  const env = useCaptureEnv();
  const client = useAiClient(runtime);
  const navigate = useNavigate();
  const formId = useId();
  const [mode, setMode] = useState<PhotoKind>(initialMode);
  const [photos, setPhotos] = useState<readonly PreparedPhoto[]>([]);
  const [phase, setPhase] = useState<Phase>({ kind: "collect" });
  const [key, setKey] = useState<Key>("checking");
  const [preparing, setPreparing] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [seconds, setSeconds] = useState(0);
  const [typed, setTyped] = useState("");
  // The code being looked up on Open Food Facts, the one read live (kept for the review), the camera's state, a drag over the screen.
  const [lookup, setLookup] = useState<string | null>(null);
  const [liveCode, setLiveCode] = useState<string | null>(null);
  const [cameraUsable, setCameraUsable] = useState<boolean | null>(null);
  const [dragging, setDragging] = useState(false);
  const gallery = useRef<HTMLInputElement>(null);
  const stopper = useRef<AbortController | null>(null);
  const photosRef = useRef(photos);
  photosRef.current = photos;
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const failWith = useCallback(
    (failure: AiFailure): void => {
      if (failure.error.kind === "aborted") {
        setOutcome({ text: t("photo.cancelled"), error: false });
        setPhase({ kind: "collect" });
        return;
      }
      if (failure.error.kind === "network" && !env.isOnline()) {
        void env.pending.save(entry.from, photosRef.current).then((kept) => setPhase({ kind: "waiting", kept }));
        return;
      }
      setPhase({ kind: "failed", text: OVERLOADED.has(failure.error.kind) ? t("photo.overloaded") : ta(aiErrorKey(failure.error)), ...(failure.error.kind === "auth" ? { fix: true as const } : {}) });
    },
    [env, entry.from, t, ta],
  );

  const send = useCallback(
    async (list: readonly PreparedPhoto[]): Promise<void> => {
      if (list.length === 0) return;
      setOutcome(null);
      if (!env.isOnline()) {
        const kept = await env.pending.save(entry.from, list);
        setPhase({ kind: "waiting", kept });
        return;
      }
      const controller = new AbortController();
      stopper.current = controller;
      setSeconds(0);
      setPhase({ kind: "sending" });
      const started = performance.now();
      const context = foodAiContext(draftFromForm(entry.form, entry.id));
      const request = photoRequest(
        context,
        list.map((p) => ({ mime: "image/jpeg" as const, base64: p.base64 })),
        list.map((p) => p.kind),
        controller.signal,
      );
      const asked = await askHedged(client, await photoReaders(client), request, (text): Result<{ readonly text: string }, AiAnswerError> => {
        const parsed = parseAiPhotoFood(text);
        return parsed.ok ? ok({ text }) : parsed;
      }, { signal: controller.signal });
      if (stopper.current !== controller) return;
      stopper.current = null;
      if (!asked.ok) {
        failWith(asked.error);
        return;
      }
      await env.pending.clear(entry.from);
      const found = scannedCode(list);
      const scan = found !== null ? { text: found.text, format: found.format } : liveCode === null ? null : { text: liveCode, format: "gtin" };
      void navigate(REVIEW_PATH, {
        replace: true,
        state: { entry, answers: [{ text: asked.value.value.text, model: asked.value.model.slice(0, 80) }], at: localIsoDate(runtime.data.ctx.now()), scan, ms: Math.round(performance.now() - started) },
      });
    },
    [env, entry, client, navigate, runtime, failWith, liveCode],
  );

  // Is there a key; are there photos kept from an earlier, offline try.
  useEffect(() => {
    let alive = true;
    void (async () => {
      const services = await client.services();
      if (!alive) return;
      setKey(services.length > 0 ? "yes" : "no");
      const kept = await env.pending.load(entry.from);
      if (!alive || kept.length === 0) return;
      setPhotos(kept);
      if (services.length > 0) void send(kept);
    })();
    return () => {
      alive = false;
    };
  }, [client, env, entry.from, send]);

  // Nothing goes on after the person leaves.
  useEffect(() => () => stopper.current?.abort(), []);

  // The connection comes back while the photos wait.
  useEffect(() => {
    if (phase.kind !== "waiting") return;
    return env.onOnline(() => void send(photosRef.current));
  }, [env, phase.kind, send]);

  // The seconds of the wait, for the person watching.
  useEffect(() => {
    if (phase.kind !== "sending") return;
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [phase.kind]);

  async function addFiles(all: readonly Blob[]): Promise<void> {
    const files = all.filter((file) => file.type.startsWith("image/") || file.type === "").slice(0, MAX_PHOTOS - photosRef.current.length);
    if (files.length === 0) return;
    const kind = modeRef.current;
    setOutcome(null);
    setPreparing((n) => n + files.length);
    for (const file of files) {
      const prepared = await env.preparePhoto(file);
      setPreparing((n) => n - 1);
      if (!prepared.ok) {
        setOutcome({ text: t("photo.unreadable"), error: true });
        continue;
      }
      setPhotos((current) => (current.length < MAX_PHOTOS ? [...current, { ...prepared.value, kind }] : current));
      // A valid code in the photo, whatever it was taken as, is looked up first: it is free and exact.
      const verdict = prepared.value.scan === null ? null : judgeScan(prepared.value.scan);
      if (verdict?.kind === "gtin") {
        setLiveCode(verdict.gtin);
        setLookup((current) => current ?? verdict.gtin);
      }
    }
  }

  function pick(event: ChangeEvent<HTMLInputElement>): void {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    void addFiles(files);
  }

  function drop(event: DragEvent<HTMLDivElement>): void {
    event.preventDefault();
    setDragging(false);
    void addFiles([...event.dataTransfer.files]);
  }

  // A picture pasted from the clipboard (a screenshot of a pack on a desktop) is a photo like the others.
  useEffect(() => {
    if (phase.kind !== "collect" || lookup !== null) return;
    const listener = (event: ClipboardEvent): void => {
      const files = [...(event.clipboardData?.files ?? [])];
      if (files.length === 0) return;
      event.preventDefault();
      void addFiles(files);
    };
    document.addEventListener("paste", listener);
    return () => document.removeEventListener("paste", listener);
  });

  async function discardPhotos(): Promise<void> {
    await env.pending.clear(entry.from);
    setPhotos([]);
    setPhase({ kind: "collect" });
  }

  const full = photos.length >= MAX_PHOTOS;

  if (phase.kind === "sending") {
    return (
      <Card>
        <div className={styles["progress"]} aria-hidden="true" />
        <p className={styles["note"]} role="status">
          {t("photo.sending").replace("{n}", String(seconds))}
        </p>
        {seconds >= SLOW_AFTER_S && <p className={styles["note"]}>{t("photo.slow")}</p>}
        <ActionBar
          secondary={
            <Button variant="tonal" onClick={() => stopper.current?.abort()}>
              {t("photo.cancel")}
            </Button>
          }
        />
      </Card>
    );
  }

  if (phase.kind === "waiting") {
    return (
      <>
        <Card level="container" role="status">
          <h2 className={styles["cardTitle"]}>{t("photo.waitingTitle")}</h2>
          <p className={styles["note"]}>{phase.kept ? t("photo.waitingBody") : t("photo.waitingNotKept")}</p>
        </Card>
        <Thumbs photos={photos} onRemove={null} onKind={null} />
        <ActionBar
          sticky
          primary={<Button onClick={() => void send(photos)}>{t("photo.sendNow")}</Button>}
          destructive={
            <Button variant="danger" onClick={() => void discardPhotos()}>
              {t("photo.drop")}
            </Button>
          }
        />
      </>
    );
  }

  if (phase.kind === "failed") {
    return (
      <>
        <ErrorState title={t("photo.failedTitle")} {...(phase.fix === undefined ? {} : { action: <KeyFixLink to={AI_KEYS_PATH} /> })}>{phase.text}</ErrorState>
        <Thumbs photos={photos} onRemove={null} onKind={null} />
        <ActionBar
          sticky
          primary={<Button onClick={() => void send(photos)}>{t("photo.retry")}</Button>}
          secondary={
            <Button variant="tonal" onClick={() => void navigate(entry.from)}>
              {t("photo.manual")}
            </Button>
          }
          tertiary={
            <Button variant="text" onClick={() => setPhase({ kind: "collect" })}>
              {t("photo.change")}
            </Button>
          }
        />
      </>
    );
  }

  if (lookup !== null) {
    return (
      <Lookup
        code={lookup}
        entry={entry}
        next={photos.length > 0 ? "read-photos" : "take-photos"}
        noKey={key === "no"}
        onAi={() => {
          setLookup(null);
          void send(photos);
        }}
        onPhotos={() => {
          setLookup(null);
          setMode("label");
        }}
        onAgain={() => {
          setLookup(null);
          setLiveCode(null);
        }}
      />
    );
  }

  const hasPhotos = photos.length > 0;
  const goal = goalOf(mode, photos, typed.trim() !== "");
  const code = scannedCode(photos);
  // With nothing typed and no code read there is nothing to search: a disabled bar would only cover the field where a code is typed.
  const idle = goal === "barcode" && typed.trim() === "" && code === null;
  const readsPhotos = goal !== "barcode";
  const primary =
    goal === "barcode" ? (
      typed.trim() !== "" ? (
        <Button type="submit" form={formId}>
          {t("mode.barcode.go")}
        </Button>
      ) : (
        <Button onClick={() => code !== null && setLookup(code.gtin)}>
          {t("mode.barcode.go")}
        </Button>
      )
    ) : (
      <Button busy={preparing > 0} disabled={!hasPhotos || key !== "yes"} onClick={() => void send(photos)}>
        {t(`mode.${goal}.go`)}
      </Button>
    );

  return (
    <div
      className={styles["dropzone"]}
      data-dragging={dragging}
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
    >
      <div className={styles["modes"]}>
        <SegmentedControl<PhotoKind>
          label={t("mode.label")}
          layout="fill"
          value={mode}
          options={PHOTO_KINDS.map((kind) => ({ value: kind, label: t(`mode.${kind}.name`) }))}
          onChange={setMode}
        />
        <p className={styles["note"]} aria-live="polite">
          {t(`mode.${mode}.help`)}
        </p>
      </div>
      <CameraView
        mode={mode}
        onCode={(gtin) => {
          setLiveCode(gtin);
          setLookup(gtin);
        }}
        onShot={(still) => void addFiles([still])}
        onUsable={setCameraUsable}
        ignoreCode={liveCode}
      >
        {({ shoot }) => (
          <div className={styles["captureRow"]} data-solo={cameraUsable === false}>
            {cameraUsable !== false && (
              <Button variant="tonal" disabled={shoot === null || full || preparing > 0} onClick={() => shoot?.()}>
                <Icon name="camera" />
                {t("photo.shoot")}
              </Button>
            )}
            <Button variant="tonal" disabled={full} onClick={() => gallery.current?.click()}>
              <Icon name="image" />
              {t("photo.gallery")}
            </Button>
          </div>
        )}
      </CameraView>
      {mode === "barcode" && (
        <TypeCode
          text={typed}
          onText={setTyped}
          formId={formId}
          onCode={(value) => {
            setLiveCode(value);
            setLookup(value);
          }}
        />
      )}
      {hasPhotos && (
        <Section title={t("photo.section")} meta={t(`photo.count.${pluralOf(photos.length, locale)}`).replace("{n}", String(photos.length))}>
          <Thumbs photos={photos} onRemove={(id) => setPhotos((current) => current.filter((p) => p.id !== id))} onKind={(id, kind) => setPhotos((current) => current.map((p) => (p.id === id ? { ...p, kind } : p)))} />
        </Section>
      )}
      {preparing === 0 && photos.some((p) => p.kind === "barcode") && code === null && <p className={styles["note"]}>{t("photo.noCodeHere")}</p>}
      {readsPhotos && hasPhotos && key === "no" && (
        <Card level="container" role="status">
          <h2 className={styles["cardTitle"]}>{t("photo.noKeyTitle")}</h2>
          <p className={styles["note"]}>{t("photo.noKeyBody")}</p>
          <Link to={AI_KEYS_PATH} className={buttonClassName("tonal")}>
            {t("photo.noKeyLink")}
          </Link>
        </Card>
      )}
      <input ref={gallery} className={styles["fileInput"]} type="file" accept="image/*" multiple tabIndex={-1} aria-hidden="true" data-testid="photo-gallery" onChange={pick} />
      {!idle && <ActionBar sticky primary={primary} />}
      {preparing > 0 && (
        <p className={styles["note"]} role="status">
          {t("photo.preparing")}
        </p>
      )}
      {full && <p className={styles["note"]}>{t("photo.max").replace("{n}", String(MAX_PHOTOS))}</p>}
      <p className={styles["note"]}>
        {t("photo.dropHint")} {t("photo.noSave")}
      </p>
      {outcome !== null && (
        <Snackbar
          error={outcome.error}
          action={
            <Button variant="text" onClick={() => setOutcome(null)}>
              {t("photo.dismiss")}
            </Button>
          }
        >
          {outcome.text}
        </Snackbar>
      )}
    </div>
  );
}

function Thumbs({ photos, onRemove, onKind }: { readonly photos: readonly PreparedPhoto[]; readonly onRemove: ((id: string) => void) | null; readonly onKind: ((id: string, kind: PhotoKind) => void) | null }) {
  const t = useCatalog(CAPTURE_MESSAGES);
  if (photos.length === 0) return null;
  return (
    <List label={t("photo.section")}>
      {photos.map((photo, index) => (
        <ListItem
          key={photo.id}
          leading={<img className={styles["thumb"]} src={photo.thumb} alt="" />}
          title={onKind === null ? t(`mode.${photo.kind}.name`) : (
            <Select aria-label={t("photo.kindOf").replace("{n}", String(index + 1))} value={photo.kind} onChange={(event) => onKind(photo.id, PHOTO_KINDS.find((k) => k === event.target.value) ?? photo.kind)}>
              {PHOTO_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {t(`mode.${kind}.name`)}
                </option>
              ))}
            </Select>
          )}
          description={t("photo.alt").replace("{n}", String(index + 1))}
          {...(onRemove === null
            ? {}
            : {
                action: (
                  <Button variant="text" aria-label={t("photo.remove").replace("{n}", String(index + 1))} onClick={() => onRemove(photo.id)}>
                    {t("photo.removeShort")}
                  </Button>
                ),
              })}
        />
      ))}
    </List>
  );
}
