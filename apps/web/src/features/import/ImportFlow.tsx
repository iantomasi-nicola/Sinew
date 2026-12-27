import { applyLegacyImport, captureLegacyPreImage, clearLegacyPreImage, DEFAULT_TARGET_TOLERANCE_PERCENT, loadLegacyPreImage, saveLegacyPreImage, sealLegacyPreImage, undoLegacyImport, type LegacyImportPlan, type LegacyPreImage } from "@sinew/data";
import { PageHeader } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import { readFileText } from "../../net/file-limits";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { PhotoScope, usePhotoService } from "../foods/photo/PhotoScope";
import { applyPhotos, type PhotoOutcome } from "./photos";
import { runPlan, type PlanRun } from "./plan-run";
import { FlowContext, type Check, type ChooseProblem, type Flow, type Phase, type Source, type UndoState, type WeightChoice } from "./flow";
import { IMPORT_MESSAGES } from "./messages";
import { StepTitle } from "./StepTitle";

/** Lets the browser paint between two slices of the import, so the progress bar moves instead of freezing. */
const breathe = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Keeps the file, the plan and the progress across the four steps; each step is its own URL under it. */
export function ImportFlow({ children }: { readonly children: ReactNode }) {
  const t = useCatalog(IMPORT_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/more">{t("import.back")}</BackLink>} title={t("import.title")} subtitle={<StepTitle />} />
      <WithRuntime>{(runtime) => <PhotoScope runtime={runtime}><Provider runtime={runtime}>{children}</Provider></PhotoScope>}</WithRuntime>
    </>
  );
}

function Provider({ runtime, children }: { readonly runtime: AppRuntime; readonly children: ReactNode }) {
  const navigate = useNavigate();
  const [source, setSource] = useState<Source | null>(null);
  const [plan, setPlan] = useState<LegacyImportPlan | null>(null);
  const [reading, setReading] = useState(false);
  const [problem, setProblem] = useState<ChooseProblem | null>(null);
  const [weights, setWeightsState] = useState<WeightChoice>("quarantine");
  const [targets, setTargetsState] = useState<string>("week");
  const [tolerance, setToleranceState] = useState<number>(DEFAULT_TARGET_TOLERANCE_PERCENT);
  const [check, setCheck] = useState<Check>({ status: "loading" });
  const [checkRun, setCheckRun] = useState(0);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const photoService = usePhotoService();
  const controller = useRef<AbortController | null>(null);
  const preImage = useRef<LegacyPreImage | null>(null);
  /** The pre-image of THIS file is taken once, before its first write; a resume keeps it. A pre-image kept from an earlier import stays until this one replaces it. */
  const captured = useRef(false);
  const [undo, setUndo] = useState<UndoState>({ status: "unavailable" });

  // The way back of the last import survives leaving the page: it is read from the device.
  useEffect(() => {
    let live = true;
    void loadLegacyPreImage(runtime.data.ctx).then(
      (saved) => {
        if (!live || saved === null || preImage.current !== null) return;
        preImage.current = saved.preImage;
        setUndo({ status: "available" });
      },
      () => undefined, // no way back is shown if it cannot be read; the import itself is not affected
    );
    return () => {
      live = false;
    };
  }, [runtime]);

  /** The planning runs away from the page's thread; a newer request replaces one still running. */
  const running = useRef<PlanRun | null>(null);
  const planWith = useCallback(async (text: string, options: Parameters<typeof runPlan>[1]) => {
    running.current?.cancel();
    const run = runPlan(text, options);
    running.current = run;
    const planned = await run.result;
    if (running.current === run) running.current = null;
    return planned;
  }, []);

  const replan = useCallback(
    (text: string, options: Parameters<typeof runPlan>[1]) => {
      void planWith(text, options).then((planned) => {
        if (planned !== "cancelled" && planned.ok) setPlan(planned.value);
      });
    },
    [planWith],
  );

  const choose = useCallback(
    async (file: File | undefined): Promise<boolean> => {
      if (file === undefined) return false;
      setProblem(null);
      setReading(true);
      try {
        const text = await readFileText(file);
        const planned = await planWith(text, { unknownWeightSource: weights, targets, targetTolerancePercent: tolerance });
        if (planned === "cancelled") return false;
        if (!planned.ok) {
          setProblem({ kind: "file", error: planned.error });
          return false;
        }
        setSource({ name: file.name, size: file.size, text });
        captured.current = false;
        setPlan(planned.value);
        setPhase({ kind: "idle" });
        return true;
      } catch {
        setProblem({ kind: "unreadable" });
        return false;
      } finally {
        setReading(false);
      }
    },
    [weights, targets, tolerance, planWith],
  );

  /** Stops the reading of a large file that is taking too long: nothing was kept, the first step stays as it was. */
  const cancelReading = useCallback(() => running.current?.cancel(), []);

  const setWeights = useCallback(
    (choice: WeightChoice) => {
      setWeightsState(choice);
      if (source === null) return;
      replan(source.text, { unknownWeightSource: choice, targets, targetTolerancePercent: tolerance });
    },
    [source, targets, tolerance, replan],
  );

  const setTargets = useCallback(
    (choice: string) => {
      setTargetsState(choice);
      if (source === null) return;
      replan(source.text, { unknownWeightSource: weights, targets: choice, targetTolerancePercent: tolerance });
    },
    [source, weights, tolerance, replan],
  );

  const setTolerance = useCallback(
    (percent: number) => {
      setToleranceState(percent);
      if (source === null) return;
      replan(source.text, { unknownWeightSource: weights, targets, targetTolerancePercent: percent });
    },
    [source, weights, targets, replan],
  );

  // What the device already holds, read without writing: new, already there, changed in Sinew.
  useEffect(() => {
    if (plan === null) return;
    let live = true;
    setCheck({ status: "loading" });
    void applyLegacyImport(runtime.data.ctx, plan, { dryRun: true }).then(
      (result) => live && setCheck(result.ok ? { status: "ready", summary: result.value } : { status: "failed" }),
      () => live && setCheck({ status: "failed" }),
    );
    return () => {
      live = false;
    };
  }, [plan, runtime, checkRun]);

  const recheck = useCallback(() => setCheckRun((n) => n + 1), []);

  const start = useCallback(() => {
    if (plan === null || phase.kind === "running") return;
    const abort = new AbortController();
    controller.current = abort;
    const photos = photoService === null ? [] : plan.photos;
    const total = plan.records.length + photos.length;
    setPhase({ kind: "running", done: 0, total, stage: "records", stopping: false });
    void navigate("/import/report");
    const fail = (cause: unknown) => setPhase({ kind: "failed", error: { code: "write-failed", collection: "-", id: "-", reason: cause instanceof Error ? cause.message : String(cause) } });
    void (async () => {
      // The state before the first write of this visit, kept so the import can be taken back; a resume keeps the first one.
      if (!captured.current) {
        captured.current = true;
        const pre = await captureLegacyPreImage(runtime.data.ctx, plan);
        preImage.current = pre;
        await saveLegacyPreImage(runtime.data.ctx, pre, false);
        setUndo({ status: "available" });
      }
      const result = await applyLegacyImport(runtime.data.ctx, plan, { signal: abort.signal, pause: breathe, onProgress: (done) => setPhase({ kind: "running", done, total, stage: "records", stopping: abort.signal.aborted }) });
      if (!result.ok) return setPhase({ kind: "failed", error: result.error });
      let outcome: PhotoOutcome | null = null;
      if (photoService !== null && photos.length > 0 && !abort.signal.aborted) {
        outcome = await applyPhotos(runtime.data.ctx, photos, {
          service: photoService,
          signal: abort.signal,
          onProgress: (done) => setPhase({ kind: "running", done: plan.records.length + done, total, stage: "photos", stopping: abort.signal.aborted }),
        });
      }
      // What the import left on each record is noted, so that an undo later never overwrites what was edited since.
      if (preImage.current !== null) {
        preImage.current = await sealLegacyPreImage(runtime.data.ctx, preImage.current);
        await saveLegacyPreImage(runtime.data.ctx, preImage.current, true);
      }
      setPhase({ kind: "done", summary: result.value, photos: outcome, interrupted: abort.signal.aborted, at: new Date(runtime.data.ctx.now()) });
      // What came in is waiting to be sent: do not wait for the next trigger.
      void runtime.sync.syncNow();
      void photoService?.flush();
    })().catch(fail);
  }, [plan, phase.kind, runtime, navigate, photoService]);

  const stop = useCallback(() => {
    controller.current?.abort();
    setPhase((current) => (current.kind === "running" ? { ...current, stopping: true } : current));
  }, []);

  const undoImport = useCallback(() => {
    const pre = preImage.current;
    if (pre === null || phase.kind === "running") return;
    setUndo({ status: "running" });
    void undoLegacyImport(runtime.data.ctx, pre).then(
      (result) => {
        if (!result.ok) return setUndo({ status: "failed", reason: `${result.error.collection}: ${result.error.reason}` });
        preImage.current = null;
        void clearLegacyPreImage(runtime.data.ctx);
        setUndo({ status: "done", summary: result.value });
        void runtime.sync.syncNow();
      },
      (cause: unknown) => setUndo({ status: "failed", reason: cause instanceof Error ? cause.message : String(cause) }),
    );
  }, [runtime, phase.kind]);

  const reset = useCallback(() => {
    setSource(null);
    setPlan(null);
    setProblem(null);
    setPhase({ kind: "idle" });
    captured.current = false;
  }, []);

  const flow = useMemo<Flow>(
    () => ({ runtime, source, plan, reading, problem, weights, targets, tolerance, check, phase, undo, choose, setWeights, setTargets, setTolerance, cancelReading, recheck, start, stop, undoImport, reset }),
    [runtime, source, plan, reading, problem, weights, targets, tolerance, check, phase, undo, choose, setWeights, setTargets, setTolerance, cancelReading, recheck, start, stop, undoImport, reset],
  );
  return <FlowContext.Provider value={flow}>{children}</FlowContext.Provider>;
}

