import type { ScanError } from "@sinew/domain";
import { Button, Card } from "@sinew/ui";
import { useEffect, useRef, useState } from "react";
import { useCatalog } from "../../../i18n/catalog";
import { Icon } from "../../../icons/Icon";
import styles from "./Capture.module.css";
import { judgeScan, SCAN_INTERVAL_MS } from "./decode";
import { useCaptureEnv, type CameraProblem } from "./env";
import { CAPTURE_MESSAGES } from "./messages";

/** How long a «I saw a code but it is no good» hint stays after the code leaves the frame. */
const HINT_MS = 2000;

type Phase = { readonly kind: "starting" } | { readonly kind: "live"; readonly torch: boolean } | { readonly kind: "problem"; readonly problem: CameraProblem };

export interface CameraViewProps {
  /** A valid product code was read in the live picture: the camera has already stopped. */
  readonly onCode: (gtin: string) => void;
  /** The shutter was pressed: a still picture to prepare like any file from the gallery. */
  readonly onShot: (still: Blob) => void;
  /** Says whether the camera is usable, so the screen can put the gallery forward when it is not. */
  readonly onUsable: (usable: boolean) => void;
  /** The shutter is refused (the most photos are taken, or one is being prepared). */
  readonly shutterDisabled: boolean;
  /** A code already looked up and set aside (back from «take photos of the label»): not read again. */
  readonly ignoreCode: string | null;
}

/**
 * The live camera of the photo screen: it looks for a product code in every picture and stops by itself at the first valid
 * one (check digit included; a QR with a GS1 link or a web address with a GTIN is reduced to the GTIN), and the shutter takes
 * a photo for the AI. When the camera cannot open it says why and leaves the gallery as the way on.
 */
export function CameraView({ onCode, onShot, onUsable, shutterDisabled, ignoreCode }: CameraViewProps) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const env = useCaptureEnv();
  const video = useRef<HTMLVideoElement>(null);
  const session = useRef<{ snapshot: () => Promise<Blob | null>; setTorch: (on: boolean) => Promise<boolean> } | null>(null);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
  const onUsableRef = useRef(onUsable);
  onUsableRef.current = onUsable;
  const ignoreRef = useRef(ignoreCode);
  ignoreRef.current = ignoreCode;
  const [phase, setPhase] = useState<Phase>({ kind: "starting" });
  const [attempt, setAttempt] = useState(0);
  const [hint, setHint] = useState<ScanError | null>(null);
  const [hit, setHit] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  useEffect(() => {
    let alive = true;
    let stop: (() => void) | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setPhase({ kind: "starting" });
    setHint(null);
    setHit(false);
    setTorchOn(false);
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
      const decoder = await env.decoder();
      if (!alive) return;
      if (video.current !== null) camera.attach(video.current);
      session.current = { snapshot: () => camera.snapshot(), setTorch: (on) => camera.setTorch(on) };
      setPhase({ kind: "live", torch: camera.torch });
      onUsableRef.current(true);
      let lastIgnored = 0;
      const tick = async (): Promise<void> => {
        if (!alive) return;
        const frame = camera.grab();
        if (frame !== null) {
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

  async function shoot(): Promise<void> {
    const still = await session.current?.snapshot();
    if (still !== null && still !== undefined) onShot(still);
  }

  if (phase.kind === "problem") {
    const retryable = phase.problem === "denied" || phase.problem === "busy" || phase.problem === "failed";
    return (
      <>
        <Card level="container" role="status">
          <h2 className={styles["cardTitle"]}>{t(`problem.${phase.problem}.title`)}</h2>
          <p className={styles["note"]}>{t(`problem.${phase.problem}.body`)}</p>
        </Card>
        {retryable && (
          <div>
            <Button variant="tonal" onClick={() => setAttempt((n) => n + 1)}>
              {t("problem.retry")}
            </Button>
          </div>
        )}
      </>
    );
  }
  return (
    <>
      <div className={styles["camera"]} data-hit={hit}>
        <video ref={video} className={styles["video"]} playsInline muted autoPlay aria-label={t("scan.aim")} />
        <div className={styles["viewfinder"]} aria-hidden="true" />
        {phase.kind === "live" && phase.torch && (
          <div className={styles["cameraTools"]}>
            <Button variant="tonal" onClick={() => void toggleTorch()} aria-pressed={torchOn}>
              {torchOn ? t("scan.torchOff") : t("scan.torchOn")}
            </Button>
          </div>
        )}
        {phase.kind === "live" && (
          <div className={styles["shutter"]}>
            <Button disabled={shutterDisabled} onClick={() => void shoot()}>
              <Icon name="camera" />
              {t("photo.shoot")}
            </Button>
          </div>
        )}
      </div>
      <p className={styles["note"]} role="status">
        {phase.kind === "starting" ? t("scan.starting") : hint === null ? t("scan.aim") : t(`scan.ignored.${hint}`)}
      </p>
    </>
  );
}
