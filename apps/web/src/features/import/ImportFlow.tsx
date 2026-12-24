import { DEFAULT_TARGET_TOLERANCE_PERCENT, planLegacyImport, type LegacyImportPlan } from "@sinew/data";
import { PageHeader } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import { readFileText } from "../../net/file-limits";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { PhotoScope, usePhotoService } from "../foods/photo/PhotoScope";
import { applyInChunks } from "./apply";
import { applyPhotos, type PhotoOutcome } from "./photos";
import { FlowContext, type Check, type ChooseProblem, type Flow, type Phase, type Source, type WeightChoice } from "./flow";
import { IMPORT_MESSAGES } from "./messages";
import { StepTitle } from "./StepTitle";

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
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const photoService = usePhotoService();
  const controller = useRef<AbortController | null>(null);

  const choose = useCallback(
    async (file: File | undefined): Promise<boolean> => {
      if (file === undefined) return false;
      setProblem(null);
      setReading(true);
      try {
        const text = await readFileText(file);
        // One breath so «reading» is painted before the (synchronous) planning of a large file.
        await new Promise((resolve) => setTimeout(resolve, 0));
        const planned = planLegacyImport(text, { unknownWeightSource: weights, targets, targetTolerancePercent: tolerance });
        if (!planned.ok) {
          setProblem({ kind: "file", error: planned.error });
          return false;
        }
        setSource({ name: file.name, size: file.size, text });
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
    [weights, targets, tolerance],
  );

  const setWeights = useCallback(
    (choice: WeightChoice) => {
      setWeightsState(choice);
      if (source === null) return;
      const planned = planLegacyImport(source.text, { unknownWeightSource: choice, targets, targetTolerancePercent: tolerance });
      if (planned.ok) setPlan(planned.value);
    },
    [source, targets, tolerance],
  );

  const setTargets = useCallback(
    (choice: string) => {
      setTargetsState(choice);
      if (source === null) return;
      const planned = planLegacyImport(source.text, { unknownWeightSource: weights, targets: choice, targetTolerancePercent: tolerance });
      if (planned.ok) setPlan(planned.value);
    },
    [source, weights, tolerance],
  );

  const setTolerance = useCallback(
    (percent: number) => {
      setToleranceState(percent);
      if (source === null) return;
      const planned = planLegacyImport(source.text, { unknownWeightSource: weights, targets, targetTolerancePercent: percent });
      if (planned.ok) setPlan(planned.value);
    },
    [source, weights, targets],
  );

  // What the device already holds, read without writing: new, already there, changed in Sinew.
  useEffect(() => {
    if (plan === null) return;
    let live = true;
    setCheck({ status: "loading" });
    void applyInChunks(runtime.data.ctx, plan, { dryRun: true }).then(
      (result) => live && setCheck(result.ok ? { status: "ready", summary: result.value } : { status: "failed" }),
      () => live && setCheck({ status: "failed" }),
    );
    return () => {
      live = false;
    };
  }, [plan, runtime]);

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
      const result = await applyInChunks(runtime.data.ctx, plan, { signal: abort.signal, onProgress: (done) => setPhase({ kind: "running", done, total, stage: "records", stopping: abort.signal.aborted }) });
      if (!result.ok) return setPhase({ kind: "failed", error: result.error });
      let outcome: PhotoOutcome | null = null;
      if (photoService !== null && photos.length > 0 && !abort.signal.aborted) {
        outcome = await applyPhotos(runtime.data.ctx, photos, {
          service: photoService,
          signal: abort.signal,
          onProgress: (done) => setPhase({ kind: "running", done: plan.records.length + done, total, stage: "photos", stopping: abort.signal.aborted }),
        });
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

  const reset = useCallback(() => {
    setSource(null);
    setPlan(null);
    setProblem(null);
    setPhase({ kind: "idle" });
  }, []);

  const flow = useMemo<Flow>(
    () => ({ runtime, source, plan, reading, problem, weights, targets, tolerance, check, phase, choose, setWeights, setTargets, setTolerance, start, stop, reset }),
    [runtime, source, plan, reading, problem, weights, targets, tolerance, check, phase, choose, setWeights, setTargets, setTolerance, start, stop, reset],
  );
  return <FlowContext.Provider value={flow}>{children}</FlowContext.Provider>;
}

