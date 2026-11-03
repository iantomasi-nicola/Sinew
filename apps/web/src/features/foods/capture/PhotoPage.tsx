import { parseAiPhotoFood, type AiAnswerError, type AiFailure } from "@sinew/data";
import { foodAiContext, ok, type Result } from "@sinew/domain";
import { ActionBar, Button, buttonClassName, Card, EmptyState, ErrorState, List, ListItem, PageHeader, Section, Snackbar } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { BackLink } from "../../../components/BackLink";
import { WithRuntime } from "../../../data/Ready";
import type { AppRuntime } from "../../../data/types";
import { useCatalog } from "../../../i18n/catalog";
import { askAi } from "../../ai/ask";
import { useAiClient } from "../../ai/AiClientContext";
import { aiErrorKey, AI_MESSAGES } from "../../ai/messages";
import { AI_KEYS_PATH } from "../../ai/AiKeys";
import { localIsoDate, pluralOf } from "../lib/numbers";
import styles from "./Capture.module.css";
import { judgeScan } from "./decode";
import { draftFromForm } from "./draft";
import { useCaptureEnv } from "./env";
import { CAPTURE_MESSAGES } from "./messages";
import { readEntry, REVIEW_PATH, SCAN_PATH, type CaptureEntry } from "./nav";
import type { PreparedPhoto } from "./photo";
import { photoRequest } from "./photo-prompt";
import { useLocale } from "../../../i18n/LocaleProvider";

/** Photos of one product at most: front, back, label, and a spare. More only costs time and money. */
export const MAX_PHOTOS = 4;

/**
 * `/foods/photo`: one or more photos of the product (camera or gallery). Each is reduced and compressed on the device
 * and a code in it is decoded there; the AI then reads brand, name, pack and label, and estimates what it cannot see.
 * The result always opens the review. Photos are not saved, except while the connection is down: then they wait on the
 * device and go out as soon as it is back.
 */
export function PhotoPage() {
  const t = useCatalog(CAPTURE_MESSAGES);
  const state = useLocation().state as unknown;
  const entry = useMemo(() => readEntry(state), [state]);
  return (
    <>
      <PageHeader back={<BackLink to={entry.from}>{t("photo.back")}</BackLink>} title={t("photo.title")} subtitle={t("photo.lead")} />
      <WithRuntime>{(runtime) => <PhotoFlow runtime={runtime} entry={entry} />}</WithRuntime>
    </>
  );
}

type Phase =
  | { readonly kind: "collect" }
  | { readonly kind: "sending" }
  | { readonly kind: "waiting"; readonly kept: boolean }
  | { readonly kind: "failed"; readonly text: string };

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

function PhotoFlow({ runtime, entry }: { readonly runtime: AppRuntime; readonly entry: CaptureEntry }) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const ta = useCatalog(AI_MESSAGES);
  const { locale } = useLocale();
  const env = useCaptureEnv();
  const client = useAiClient(runtime);
  const navigate = useNavigate();
  const [photos, setPhotos] = useState<readonly PreparedPhoto[]>([]);
  const [phase, setPhase] = useState<Phase>({ kind: "collect" });
  const [key, setKey] = useState<Key>("checking");
  const [preparing, setPreparing] = useState(0);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [seconds, setSeconds] = useState(0);
  const take = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const stopper = useRef<AbortController | null>(null);
  const photosRef = useRef(photos);
  photosRef.current = photos;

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
      setPhase({ kind: "failed", text: ta(aiErrorKey(failure.error)) });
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
      const context = foodAiContext(draftFromForm(entry.form, entry.id));
      const request = photoRequest(context, list.map((p) => ({ mime: "image/jpeg" as const, base64: p.base64 })), controller.signal);
      const asked = await askAi(client, request, (text): Result<{ readonly text: string }, AiAnswerError> => {
        const parsed = parseAiPhotoFood(text);
        return parsed.ok ? ok({ text }) : parsed;
      });
      if (stopper.current !== controller) return;
      stopper.current = null;
      if (!asked.ok) {
        failWith(asked.error);
        return;
      }
      await env.pending.clear(entry.from);
      const scan = scannedCode(list);
      void navigate(REVIEW_PATH, {
        replace: true,
        state: { entry, answers: [{ text: asked.value.value.text, model: asked.value.model.slice(0, 80) }], at: localIsoDate(runtime.data.ctx.now()), scan: scan === null ? null : { text: scan.text, format: scan.format } },
      });
    },
    [env, entry, client, navigate, runtime, failWith],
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

  async function add(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const files = [...(event.target.files ?? [])].slice(0, MAX_PHOTOS - photos.length);
    event.target.value = "";
    if (files.length === 0) return;
    setOutcome(null);
    setPreparing((n) => n + files.length);
    for (const file of files) {
      const prepared = await env.preparePhoto(file);
      setPreparing((n) => n - 1);
      if (prepared.ok) setPhotos((current) => (current.length < MAX_PHOTOS ? [...current, prepared.value] : current));
      else setOutcome({ text: t("photo.unreadable"), error: true });
    }
  }

  async function drop(): Promise<void> {
    await env.pending.clear(entry.from);
    setPhotos([]);
    setPhase({ kind: "collect" });
  }

  if (key === "no") {
    return (
      <EmptyState
        title={t("photo.noKeyTitle")}
        action={
          <ActionBar
            primary={
              <Link to={AI_KEYS_PATH} className={buttonClassName("filled")}>
                {t("photo.noKeyLink")}
              </Link>
            }
            tertiary={
              <Link to={SCAN_PATH} state={{ entry }} className={buttonClassName("text")}>
                {t("photo.orScan")}
              </Link>
            }
          />
        }
      >
        {t("photo.noKeyBody")}
      </EmptyState>
    );
  }

  const code = scannedCode(photos);
  const full = photos.length >= MAX_PHOTOS;

  if (phase.kind === "sending") {
    return (
      <Card>
        <div className={styles["progress"]} aria-hidden="true" />
        <p className={styles["note"]} role="status">
          {t("photo.sending").replace("{n}", String(seconds))}
        </p>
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
        <Thumbs photos={photos} onRemove={null} />
        <ActionBar
          sticky
          primary={<Button onClick={() => void send(photos)}>{t("photo.sendNow")}</Button>}
          destructive={
            <Button variant="danger" onClick={() => void drop()}>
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
        <ErrorState title={t("photo.failedTitle")}>{phase.text}</ErrorState>
        <Thumbs photos={photos} onRemove={null} />
        <ActionBar
          sticky
          primary={<Button onClick={() => void send(photos)}>{t("photo.retry")}</Button>}
          tertiary={
            <Button variant="text" onClick={() => setPhase({ kind: "collect" })}>
              {t("photo.change")}
            </Button>
          }
        />
      </>
    );
  }

  const blocked = full || key === "checking";
  return (
    <>
      {photos.length > 0 && (
        <Section title={t("photo.section")} meta={t(`photo.count.${pluralOf(photos.length, locale)}`).replace("{n}", String(photos.length))}>
          <Thumbs photos={photos} onRemove={(id) => setPhotos((current) => current.filter((p) => p.id !== id))} />
        </Section>
      )}
      {code !== null && (
        <Card level="container">
          <p className={styles["note"]}>{t("photo.codeFound").replace("{code}", code.gtin)}</p>
        </Card>
      )}
      <input ref={take} className={styles["fileInput"]} type="file" accept="image/*" capture="environment" tabIndex={-1} aria-hidden="true" data-testid="photo-take" onChange={(event) => void add(event)} />
      <input ref={gallery} className={styles["fileInput"]} type="file" accept="image/*" multiple tabIndex={-1} aria-hidden="true" data-testid="photo-gallery" onChange={(event) => void add(event)} />
      <ActionBar
        sticky
        primary={
          photos.length === 0 ? (
            <Button disabled={blocked} onClick={() => take.current?.click()}>
              {t("photo.take")}
            </Button>
          ) : (
            <Button busy={preparing > 0} onClick={() => void send(photos)}>
              {t("photo.done")}
            </Button>
          )
        }
        secondary={
          <>
            {photos.length > 0 && (
              <Button variant="tonal" disabled={blocked} onClick={() => take.current?.click()}>
                {t("photo.another")}
              </Button>
            )}
            <Button variant="tonal" disabled={blocked} onClick={() => gallery.current?.click()}>
              {t("photo.gallery")}
            </Button>
          </>
        }
      />
      {preparing > 0 && (
        <p className={styles["note"]} role="status">
          {t("photo.preparing")}
        </p>
      )}
      {full && <p className={styles["note"]}>{t("photo.max").replace("{n}", String(MAX_PHOTOS))}</p>}
      <p className={styles["note"]}>{t("photo.noSave")}</p>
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
    </>
  );
}

function Thumbs({ photos, onRemove }: { readonly photos: readonly PreparedPhoto[]; readonly onRemove: ((id: string) => void) | null }) {
  const t = useCatalog(CAPTURE_MESSAGES);
  if (photos.length === 0) return null;
  return (
    <List label={t("photo.section")}>
      {photos.map((photo, index) => (
        <ListItem
          key={photo.id}
          leading={<img className={styles["thumb"]} src={photo.thumb} alt="" />}
          title={t("photo.alt").replace("{n}", String(index + 1))}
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
