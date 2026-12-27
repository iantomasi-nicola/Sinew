import type { ScanError } from "@sinew/domain";
import { Button, Card } from "@sinew/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useCatalog } from "../../../i18n/catalog";
import styles from "./Capture.module.css";
import { judgeScan, SCAN_INTERVAL_MS, type FrameDecoder } from "./decode";
import { useCaptureEnv, type CameraProblem } from "./env";
import { CAPTURE_MESSAGES } from "./messages";
import type { PhotoKind } from "./photo";

/** How long a «I saw a code but it is no good» hint stays after the code leaves the frame. */
const HINT_MS = 2000;
/** «Closer» is one fixed step: the way to read a small code or a long label from a distance without a slider to drag. */
const ZOOM_FACTOR = 2;

type Phase = { readonly kind: "starting" } | { readonly kind: "live"; readonly torch: boolean; readonly zoom: boolean } | { readonly kind: "problem"; readonly problem: CameraProblem };

export interface CameraViewProps {
  /** What is being photographed: it sets the guide on the picture, and only the bar code mode looks for a code by itself. */
  readonly mode: PhotoKind;
  /** A valid product code was read in the live picture: the camera has already stopped. */
  readonly onCode: (gtin: string) => void;
  /** The shutter was pressed: a still picture to prepare like any file from the gallery. */
  readonly onShot: (still: Blob) => void;
  /** Says whether the camera is usable, so the screen can put the gallery forward when it is not. */
  readonly onUsable: (usable: boolean) => void;
  /** A code already looked up and set aside (back from «take photos of the label»): not read again. */
  readonly ignoreCode: string | null;
  /** What the guide asks to frame, when it is not what the mode says (the page of a recipe). */
  readonly aim?: string;
  /** The buttons under the picture (shutter and gallery): `shoot` is `null` until the camera is live. */
  readonly children: (camera: { readonly shoot: (() => void) | null }) => ReactNode;
}

/**
 * The live camera of the photo screen: it looks for a product code in every picture and stops by itself at the first valid
 * one (check digit included; a QR with a GS1 link or a web address with a GTIN is reduced to the GTIN), and the shutter takes
 * a photo for the AI. When the camera cannot open it says why and leaves the gallery as the way on.
 */
export function CameraView({ mode, onCode, onShot, onUsable, ignoreCode, aim, children }: CameraViewProps) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const env = useCaptureEnv();
  const video = useRef<HTMLVideoElement>(null);
  const session = useRef<{ snapshot: () => Promise<Blob | null>; setTorch: (on: boolean) => Promise<boolean>; setZoom: (factor: number) => Promise<number> } | null>(null);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const onUsableRef = useRef(onUsable);
  onUsableRef.current = onUsable;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const ignoreRef = useRef(ignoreCode);
  ignoreRef.current = ignoreCode;
  const [phase, setPhase] = useState<Phase>({ kind: "starting" });
  const [attempt, setAttempt] = useState(0);
  const [hint, setHint] = useState<ScanError | null>(null);
  const [hit, setHit] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [closer, setCloser] = useState(false);

  useEffect(() => {
    let alive = true;
    let stop: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setPhase({ kind: "starting" });
    setHint(null);
    setHit(false);
    setTorchOn(false);
    setCloser(false);
    void (async () => {
      const opened = await env.openCamera();
      if (!alive) {
        if (opened.ok) opened.value.stop();
        return;
      }
      if (!opened.ok) {
        setPhase({ kind: "problem", problem: opened.error });
        onUsableRef.current(false);
        return;
      }
      const camera = opened.value;
      stop = () => camera.stop();
      let decoder: FrameDecoder;
      try {
        decoder = await env.decoder();
      } catch {
        // The decoder is a chunk of its own: without network (or after an update) it cannot be downloaded. Without it the camera would only show a picture.
        camera.stop();
        stop = null;
        if (alive) {
          setPhase({ kind: "problem", problem: "failed" });
          onUsableRef.current(false);
        }
        return;
      }
      if (!alive) return;
      if (video.current !== null) camera.attach(video.current);
      session.current = { snapshot: () => camera.snapshot(), setTorch: (on) => camera.setTorch(on), setZoom: (factor) => camera.setZoom(factor) };
      setPhase({ kind: "live", torch: camera.torch, zoom: camera.zoomMax >= ZOOM_FACTOR });
      onUsableRef.current(true);
      let lastIgnored = 0;
      const tick = async (): Promise<void> => {
        if (!alive) return;
        const frame = camera.grab();
        // Photographing a label or a pack: a bar code in the picture is not what the person is after (the photo is read for one afterwards).
        if (frame !== null && modeRef.current === "barcode") {
          const found = await decoder.decode(frame);
          if (!alive) return;
          if (found !== null) {
            const verdict = judgeScan(found);
            if (verdict.kind === "gtin") {
              // The code that was just set aside is still in front of the camera: keep looking at the rest.
              if (verdict.gtin !== ignoreRef.current) {
                env.vibrate(60);
                setHit(true);
                camera.stop();
                onCodeRef.current(verdict.gtin);
                return;
              }
            } else {
              lastIgnored = Date.now();
              setHint(verdict.reason);
            }
          } else if (lastIgnored !== 0 && Date.now() - lastIgnored > HINT_MS) {
            lastIgnored = 0;
            setHint(null);
          }
        }
        timer = setTimeout(() => void tick(), SCAN_INTERVAL_MS);
      };
      void tick();
    })();
    return () => {
      alive = false;
      clearTimeout(timer);
      stop?.();
      session.current = null;
    };
  }, [env, attempt]);

  async function toggleTorch(): Promise<void> {
    const next = !torchOn;
    const result = await session.current?.setTorch(next);
    setTorchOn(result === true && next);
  }

  async function toggleZoom(): Promise<void> {
    const next = !closer;
    const now = await session.current?.setZoom(next ? ZOOM_FACTOR : 1);
    setCloser(next && now === ZOOM_FACTOR);
  }

  async function shoot(): Promise<void> {
    const still = await session.current?.snapshot();
    if (still !== null && still !== undefined) onShot(still);
  }

  const shootNow = phase.kind === "live" ? () => void shoot() : null;
  if (phase.kind === "problem") {
    const retryable = phase.problem === "denied" || phase.problem === "busy" || phase.problem === "failed";
    return (
      <>
        <Card level="container" role="status">
          <h2 className={styles["cardTitle"]}>{t(`problem.${phase.problem}.title`)}</h2>
          <p className={styles["note"]}>{t(`problem.${phase.problem}.body`)}</p>
          {retryable && (
            <div>
              <Button variant="tonal" onClick={() => setAttempt((n) => n + 1)}>
                {t("problem.retry")}
              </Button>
            </div>
          )}
        </Card>
        {children({ shoot: null })}
      </>
    );
  }
  const status = phase.kind === "starting" ? t("scan.starting") : mode === "barcode" && hint !== null ? t(`scan.ignored.${hint}`) : null;
  return (
    <>
      <div className={styles["camera"]} data-hit={hit} data-mode={mode}>
        <video ref={video} className={styles["video"]} playsInline muted autoPlay aria-label={aim ?? t(`mode.${mode}.aim`)} />
        <div className={styles["viewfinder"]} aria-hidden="true" />
        {phase.kind === "live" && (phase.torch || phase.zoom) && (
          <div className={styles["cameraTools"]}>
            {phase.torch && (
              <Button variant="tonal" onClick={() => void toggleTorch()} aria-pressed={torchOn}>
                {torchOn ? t("scan.torchOff") : t("scan.torchOn")}
              </Button>
            )}
            {phase.zoom && (
              <Button variant="tonal" onClick={() => void toggleZoom()} aria-pressed={closer}>
                {closer ? t("scan.zoomOut") : t("scan.zoomIn")}
              </Button>
            )}
          </div>
        )}
      </div>
      {status !== null && (
        <p className={styles["note"]} role="status">
          {status}
        </p>
      )}
      {children({ shoot: shootNow })}
    </>
  );
}
