import { normalizeBarcode, type ScanError } from "@sinew/domain";
import { Button, EmptyState, ErrorState, Field } from "@sinew/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { Disclosure } from "../../../components/Disclosure";
import { useCatalog } from "../../../i18n/catalog";
import { FOODS_MESSAGES } from "../messages";
import { useOffProduct } from "../off/hooks";
import styles from "./Capture.module.css";
import { judgeScan, SCAN_INTERVAL_MS } from "./decode";
import { useCaptureEnv, type CameraProblem } from "./env";
import { CAPTURE_MESSAGES } from "./messages";
import { PHOTO_PATH, readEntry, type CaptureEntry } from "./nav";

/** How long a «I saw a code but it is no good» hint stays after the code leaves the frame. */
const HINT_MS = 2000;

/**
 * `/foods/scan`: the camera looks for a product code and stops by itself at the first valid one (check digit included;
 * a QR with a GS1 link or a web address with a GTIN is reduced to the GTIN). Then Open Food Facts is asked; a product
 * found opens the import preview, one not found offers the photo of the label. Everything happens on the device; no
 * picture is saved.
 */
export function ScanPage() {
  const t = useCatalog(CAPTURE_MESSAGES);
  const state = useLocation().state as unknown;
  const entry = useMemo(() => readEntry(state), [state]);
  const [code, setCode] = useState<string | null>(null);
  return (
    <>
      <h1 className={styles["title"]}>{t("scan.title")}</h1>
      <div className={styles["stack"]}>
        {code === null ? <Scanner onCode={setCode} /> : <Lookup code={code} entry={entry} onAgain={() => setCode(null)} />}
        <Link to={entry.from} className={styles["plainLink"]}>
          {t("scan.back")}
        </Link>
      </div>
    </>
  );
}

type Phase = { readonly kind: "starting" } | { readonly kind: "live"; readonly engine: "native" | "javascript"; readonly torch: boolean } | { readonly kind: "problem"; readonly problem: CameraProblem };

function Scanner({ onCode }: { readonly onCode: (gtin: string) => void }) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const env = useCaptureEnv();
  const video = useRef<HTMLVideoElement>(null);
  const torchControl = useRef<((on: boolean) => Promise<boolean>) | null>(null);
  const onCodeRef = useRef(onCode);
  onCodeRef.current = onCode;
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
        return;
      }
      const session = opened.value;
      stop = () => session.stop();
      const decoder = await env.decoder();
      if (!alive) return;
      if (video.current !== null) session.attach(video.current);
      torchControl.current = session.torch ? (on) => session.setTorch(on) : null;
      setPhase({ kind: "live", engine: decoder.engine, torch: session.torch });
      let lastIgnored = 0;
      const tick = async (): Promise<void> => {
        if (!alive) return;
        const frame = session.grab();
        if (frame !== null) {
          const found = await decoder.decode(frame);
          if (!alive) return;
          if (found !== null) {
            const verdict = judgeScan(found);
            if (verdict.kind === "gtin") {
              env.vibrate(60);
              setHit(true);
              session.stop();
              onCodeRef.current(verdict.gtin);
              return;
            }
            lastIgnored = Date.now();
            setHint(verdict.reason);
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
      torchControl.current = null;
    };
  }, [env, attempt]);

  async function toggleTorch(): Promise<void> {
    const next = !torchOn;
    const result = await torchControl.current?.(next);
    setTorchOn(result === true && next);
  }

  if (phase.kind === "problem") {
    return (
      <>
        <ErrorState
          title={t(`problem.${phase.problem}.title`)}
          action={
            phase.problem === "insecure" || phase.problem === "unsupported" || phase.problem === "no-camera" ? undefined : (
              <Button variant="tonal" onClick={() => setAttempt((n) => n + 1)}>
                {t("problem.retry")}
              </Button>
            )
          }
        >
          {t(`problem.${phase.problem}.body`)}
        </ErrorState>
        <ManualCode onCode={onCode} />
      </>
    );
  }
  return (
    <>
      <p className={styles["lead"]}>{t("scan.lead")}</p>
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
        <p className={styles["cameraNote"]} role="status">
          {phase.kind === "starting" ? t("scan.starting") : hint === null ? t("scan.aim") : t(`scan.ignored.${hint}`)}
        </p>
      </div>
      {phase.kind === "live" && <p className={styles["hint"]}>{t(`scan.engine.${phase.engine}`)}</p>}
      <Disclosure title={t("scan.manual")}>
        <ManualCode onCode={onCode} />
      </Disclosure>
    </>
  );
}

/** The code typed by hand: the same checks as the rest of the app (length and check digit). */
function ManualCode({ onCode }: { readonly onCode: (gtin: string) => void }) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const tf = useCatalog(FOODS_MESSAGES);
  const [text, setText] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  function submit(): void {
    const normal = normalizeBarcode(text);
    if (!normal.ok) {
      setProblem(tf(`off.bad.${normal.error}`));
      return;
    }
    setProblem(null);
    onCode(normal.value);
  }
  return (
    <form
      className={styles["stack"]}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Field
        label={t("scan.manualField")}
        name="manual-barcode"
        inputMode="numeric"
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
        hint={t("scan.manualHint")}
        {...(problem === null ? {} : { error: problem })}
      />
      <div className={styles["row"]}>
        <Button onClick={submit}>{t("scan.manualGo")}</Button>
      </div>
    </form>
  );
}

function Lookup({ code, entry, onAgain }: { readonly code: string; readonly entry: CaptureEntry; readonly onAgain: () => void }) {
  const t = useCatalog(CAPTURE_MESSAGES);
  const { state, retry } = useOffProduct(code);
  const navigate = useNavigate();
  const found = state.status === "ready";

  useEffect(() => {
    if (found) void navigate(`/foods/off/${code}`, { replace: true });
  }, [found, code, navigate]);

  const withCode = { ...entry, form: { ...entry.form, barcode: code } };
  const codeOnly = (
    <Button
      variant="tonal"
      onClick={() => void navigate(entry.from, { state: { applied: { form: withCode.form, via: "scan", changed: 1, conflicts: 0 } } })}
    >
      {t("lookup.codeOnly")}
    </Button>
  );
  const photo = <Button onClick={() => void navigate(PHOTO_PATH, { state: { entry: withCode } })}>{t("lookup.photo")}</Button>;

  if (state.status === "failed") {
    const missing = state.error.kind === "not-found";
    return (
      <EmptyState
        title={missing ? t("lookup.notFoundTitle") : t("lookup.offlineTitle")}
        action={
          <div className={styles["row"]}>
            {photo}
            {codeOnly}
            {!missing && (
              <Button variant="tonal" onClick={retry}>
                {t("lookup.retry")}
              </Button>
            )}
            <Button variant="text" onClick={onAgain}>
              {t("lookup.again")}
            </Button>
          </div>
        }
      >
        {(missing ? t("lookup.notFoundBody") : t("lookup.offlineBody")).replace("{code}", code)}
      </EmptyState>
    );
  }
  return (
    <p className={styles["lead"]} role="status">
      {t("lookup.loading").replace("{code}", code)}
    </p>
  );
}
