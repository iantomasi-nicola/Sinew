import { parseAiRecipe, type AiAnswerError, type AiFailure } from "@sinew/data";
import { ok, type Result } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Callout, Card, ErrorState, Field, List, ListItem, PageHeader, Section, SegmentedControl, Snackbar } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Link, useNavigate } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { Icon } from "../../../icons/Icon";
import { askHedged, photoReaders } from "../../ai/ask";
import { AI_KEYS_PATH } from "../../ai/keys-paths";
import { KeyFixLink } from "../../ai/KeyFixLink";
import { useAiClient } from "../../ai/AiClientContext";
import { aiErrorKey, AI_MESSAGES } from "../../ai/messages";
import { CameraView } from "../capture/CameraView";
import styles from "../capture/Capture.module.css";
import { useCaptureEnv } from "../capture/env";
import type { PreparedPhoto } from "../capture/photo";
import { TextAreaField } from "../components/controls";
import { localIsoDate, pluralOf } from "../lib/numbers";
import { useLocale } from "../../../i18n/LocaleProvider";
import { FOODS_MESSAGES } from "../messages";
import { IMPORT_REVIEW_PATH, SOURCE_KINDS, type ImportReviewState } from "./nav";
import { RECIPE_IMPORT_MESSAGES } from "./messages";
import { fetchRecipePage } from "./page";
import { recipeRequest, type RecipeSourceKind } from "./prompt";

/** Pages of one recipe at most: a recipe is a page or two, and more only costs time and money. */
export const MAX_RECIPE_PHOTOS = 6;

/** After this many seconds the screen says the first model is slow and a second one is helping. */
const SLOW_AFTER_S = 6;

/** The kinds of error that mean «the service is overloaded or not answering»: the screen says so in plain words. */
const OVERLOADED = new Set(["server", "rate-limited", "timeout", "network"]);

/**
 * `/recipes/import`: a recipe from a pasted text, from photos (camera or gallery, several pages) or from a link. The AI turns it
 * into ingredients with grams, millilitres or pieces; the answer always opens the review (`/recipes/import/review`), where
 * every line is checked and nothing is saved before the person says so. A link is read by a server function (it needs the account
 * and the network); when it cannot be read the screen says why and the text can be pasted instead.
 */
export function ImportPage() {
  const t = useCatalog(RECIPE_IMPORT_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/recipes">{tf("nav.recipes")}</BackLink>} title={t("import.title")} subtitle={t("import.lead")} />
      <WithRuntime>{(runtime) => <ImportFlow runtime={runtime} />}</WithRuntime>
    </>
  );
}

type Phase =
  | { readonly kind: "collect" }
  | { readonly kind: "reading" }
  | { readonly kind: "sending" }
  | { readonly kind: "failed"; readonly text: string; readonly fix?: true };

function ImportFlow({ runtime }: { readonly runtime: AppRuntime }) {
  const t = useCatalog(RECIPE_IMPORT_MESSAGES);
  const ta = useCatalog(AI_MESSAGES);
  const { locale } = useLocale();
  const env = useCaptureEnv();
  const client = useAiClient(runtime);
  const navigate = useNavigate();
  const [source, setSource] = useState<RecipeSourceKind>("text");
  const [text, setText] = useState("");
  const [link, setLink] = useState("");
  const [photos, setPhotos] = useState<readonly PreparedPhoto[]>([]);
  const [phase, setPhase] = useState<Phase>({ kind: "collect" });
  const [key, setKey] = useState<"checking" | "yes" | "no">("checking");
  const [preparing, setPreparing] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const [note, setNote] = useState<{ readonly text: string; readonly error: boolean } | null>(null);
  const [cameraUsable, setCameraUsable] = useState<boolean | null>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const stopper = useRef<AbortController | null>(null);
  const photosRef = useRef(photos);
  photosRef.current = photos;

  useEffect(() => {
    let alive = true;
    void client.services().then((services) => alive && setKey(services.length > 0 ? "yes" : "no"));
    return () => {
      alive = false;
    };
  }, [client]);

  // Nothing goes on after the person leaves.
  useEffect(() => () => stopper.current?.abort(), []);

  // The seconds of the wait, for the person watching.
  useEffect(() => {
    if (phase.kind !== "sending") return;
    const timer = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, [phase.kind]);

  const failWith = useCallback(
    (failure: AiFailure): void => {
      if (failure.error.kind === "aborted") {
        setNote({ text: t("import.cancelled"), error: false });
        setPhase({ kind: "collect" });
        return;
      }
      setPhase({ kind: "failed", text: OVERLOADED.has(failure.error.kind) ? t("import.overloaded") : ta(aiErrorKey(failure.error)), ...(failure.error.kind === "auth" ? { fix: true as const } : {}) });
    },
    [t, ta],
  );

  /** Asks the AI about the recipe (the text of a page, a paste, or the photos) and opens the review with the answer. */
  const ask = useCallback(
    async (kind: RecipeSourceKind, body: string, host: string | null, controller: AbortController): Promise<void> => {
      if (!env.isOnline()) {
        setPhase({ kind: "failed", text: t("import.offline") });
        return;
      }
      setSeconds(0);
      setPhase({ kind: "sending" });
      const started = performance.now();
      const images = kind === "photo" ? photosRef.current.map((p) => ({ mime: "image/jpeg" as const, base64: p.base64 })) : [];
      const asked = await askHedged(client, await photoReaders(client), recipeRequest(kind, body, images, controller.signal), (answer): Result<{ readonly text: string }, AiAnswerError> => {
        const parsed = parseAiRecipe(answer);
        return parsed.ok ? ok({ text: answer }) : parsed;
      }, { signal: controller.signal });
      if (stopper.current !== controller) return;
      stopper.current = null;
      if (!asked.ok) {
        failWith(asked.error);
        return;
      }
      const state: ImportReviewState = {
        source: kind,
        host,
        answer: { text: asked.value.value.text, model: asked.value.model.slice(0, 80) },
        at: localIsoDate(runtime.data.ctx.now()),
        ms: Math.round(performance.now() - started),
      };
      void navigate(IMPORT_REVIEW_PATH, { replace: true, state });
    },
    [env, client, navigate, runtime, failWith, t],
  );

  async function go(): Promise<void> {
    setNote(null);
    const controller = new AbortController();
    stopper.current = controller;
    if (source === "link") {
      // Reading a page is the job of a server function that needs the signed-in account: say so before asking, never after a refusal.
      const functions = runtime.sync.functionsClient();
      const unavailable = !env.isOnline() ? "import.offline" : !runtime.sync.getSnapshot().configured ? "link.local-only" : functions === null ? "link.signed-out" : null;
      if (unavailable !== null || functions === null) {
        stopper.current = null;
        setPhase({ kind: "failed", text: t(unavailable ?? "link.signed-out") });
        return;
      }
      setPhase({ kind: "reading" });
      const page = await fetchRecipePage(functions, link, controller.signal);
      if (stopper.current !== controller) return;
      if (!page.ok) {
        stopper.current = null;
        if (page.error === "aborted") {
          setNote({ text: t("import.cancelled"), error: false });
          setPhase({ kind: "collect" });
          return;
        }
        // The page could not be read: the way on is to paste its text, and the screen says so.
        setPhase({ kind: "failed", text: t(`link.${page.error}`) });
        return;
      }
      await ask("link", page.value.text, page.value.host, controller);
      return;
    }
    await ask(source, source === "text" ? text : "", null, controller);
  }

  async function addFiles(all: readonly Blob[]): Promise<void> {
    const files = all.filter((file) => file.type.startsWith("image/") || file.type === "").slice(0, MAX_RECIPE_PHOTOS - photosRef.current.length);
    if (files.length === 0) return;
    setNote(null);
    setPreparing((n) => n + files.length);
    for (const file of files) {
      const prepared = await env.preparePhoto(file);
      setPreparing((n) => n - 1);
      if (!prepared.ok) {
        setNote({ text: t("import.unreadable"), error: true });
        continue;
      }
      setPhotos((current) => (current.length < MAX_RECIPE_PHOTOS ? [...current, { ...prepared.value, kind: "label" }] : current));
    }
  }

  function pick(event: ChangeEvent<HTMLInputElement>): void {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";
    void addFiles(files);
  }

  const ready = useMemo(() => {
    if (key !== "yes") return false;
    if (source === "text") return text.trim().length >= 10;
    if (source === "link") return link.trim() !== "";
    return photos.length > 0;
  }, [key, source, text, link, photos.length]);

  if (phase.kind === "reading" || phase.kind === "sending") {
    return (
      <Card>
        <div className={styles["progress"]} aria-hidden="true" />
        <p className={styles["note"]} role="status">
          {phase.kind === "reading" ? t("import.reading") : t("import.sending").replace("{n}", String(seconds))}
        </p>
        {phase.kind === "sending" && seconds >= SLOW_AFTER_S && <p className={styles["note"]}>{t("import.slow")}</p>}
        <ActionBar
          secondary={
            <Button variant="tonal" onClick={() => stopper.current?.abort()}>
              {t("import.cancel")}
            </Button>
          }
        />
      </Card>
    );
  }

  if (phase.kind === "failed") {
    return (
      <>
        <ErrorState title={t("import.failedTitle")} {...(phase.fix === undefined ? {} : { action: <KeyFixLink to={AI_KEYS_PATH} /> })}>{phase.text}</ErrorState>
        <ActionBar
          sticky
          primary={<Button onClick={() => void go()}>{t("import.retry")}</Button>}
          secondary={
            source === "link" ? (
              <Button
                variant="tonal"
                onClick={() => {
                  setSource("text");
                  setPhase({ kind: "collect" });
                }}
              >
                {t("import.pasteInstead")}
              </Button>
            ) : (
              <Button variant="tonal" onClick={() => setPhase({ kind: "collect" })}>
                {t("import.change")}
              </Button>
            )
          }
        />
      </>
    );
  }

  const full = photos.length >= MAX_RECIPE_PHOTOS;
  return (
    <div className={styles["form"]}>
      <SegmentedControl
        label={t("import.source")}
        layout="fill"
        value={source}
        options={SOURCE_KINDS.map((kind) => ({ value: kind, label: t(`source.${kind}`) }))}
        onChange={setSource}
      />
      <p className={styles["note"]} aria-live="polite">
        {t(`source.${source}.help`)}
      </p>

      {source === "text" && <TextAreaField label={t("text.label")} name="recipe-text" rows={8} value={text} onChange={(event) => setText(event.target.value)} />}

      {source === "link" && (
        <>
          <Field label={t("link.label")} type="url" name="recipe-link" inputMode="url" autoComplete="off" value={link} onChange={(event) => setLink(event.target.value)} />
          <Callout>{t("link.privacy")}</Callout>
        </>
      )}

      {source === "photo" && (
        <>
          <CameraView mode="label" aim={t("photo.aim")} onCode={() => undefined} onShot={(still) => void addFiles([still])} onUsable={setCameraUsable} ignoreCode={null}>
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
          {photos.length > 0 && (
            <Section title={t("photo.section")} meta={t(`photo.count.${pluralOf(photos.length, locale)}`).replace("{n}", String(photos.length))}>
              <List label={t("photo.section")}>
                {photos.map((photo, index) => (
                  <ListItem
                    key={photo.id}
                    leading={<img className={styles["thumb"]} src={photo.thumb} alt="" />}
                    title={t("photo.page").replace("{n}", String(index + 1))}
                    action={
                      <Button variant="text" aria-label={t("photo.remove").replace("{n}", String(index + 1))} onClick={() => setPhotos((current) => current.filter((p) => p.id !== photo.id))}>
                        {t("photo.removeShort")}
                      </Button>
                    }
                  />
                ))}
              </List>
            </Section>
          )}
          {full && <p className={styles["note"]}>{t("photo.max").replace("{n}", String(MAX_RECIPE_PHOTOS))}</p>}
          {preparing > 0 && (
            <p className={styles["note"]} role="status">
              {t("photo.preparing")}
            </p>
          )}
          <input ref={gallery} className={styles["fileInput"]} type="file" accept="image/*" multiple tabIndex={-1} aria-hidden="true" data-testid="recipe-gallery" onChange={pick} />
        </>
      )}

      {key === "no" && (
        <Card level="container" role="status">
          <h2 className={styles["cardTitle"]}>{t("import.noKeyTitle")}</h2>
          <p className={styles["note"]}>{t("import.noKeyBody")}</p>
          <Link to={AI_KEYS_PATH} className={buttonClassName("tonal")}>
            {t("import.noKeyLink")}
          </Link>
        </Card>
      )}
      <ActionBar
        sticky
        primary={
          <Button busy={preparing > 0} disabled={!ready} onClick={() => void go()}>
            {t(`source.${source}.go`)}
          </Button>
        }
      />
      <p className={styles["note"]}>{t(source === "photo" ? "import.noSavePhoto" : "import.noSave")}</p>
      {note !== null && (
        <Snackbar
          error={note.error}
          action={
            <Button variant="text" onClick={() => setNote(null)}>
              {t("import.dismiss")}
            </Button>
          }
        >
          {note.text}
        </Snackbar>
      )}
    </div>
  );
}
