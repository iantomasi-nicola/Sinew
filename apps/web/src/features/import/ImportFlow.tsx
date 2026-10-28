import { planLegacyImport, type LegacyImportPlan } from "@sinew/data";
import { PageHeader } from "@sinew/ui";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { BackLink } from "../../components/BackLink";
import { WithRuntime } from "../../data/Ready";
import type { AppRuntime } from "../../data/types";
import { useCatalog } from "../../i18n/catalog";
import { applyInChunks } from "./apply";
import { FlowContext, type Check, type ChooseProblem, type Flow, type Phase, type Source, type WeightChoice } from "./flow";
import { IMPORT_MESSAGES } from "./messages";
import { StepTitle } from "./StepTitle";

/** Keeps the file, the plan and the progress across the four steps; each step is its own URL under it. */
export function ImportFlow({ children }: { readonly children: ReactNode }) {
  const t = useCatalog(IMPORT_MESSAGES);
  return (
    <>
      <PageHeader back={<BackLink to="/more">{t("import.back")}</BackLink>} title={t("import.title")} subtitle={<StepTitle />} />
      <WithRuntime>{(runtime) => <Provider runtime={runtime}>{children}</Provider>}</WithRuntime>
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
  const [check, setCheck] = useState<Check>({ status: "loading" });
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });

  const choose = useCallback(
    async (file: File | undefined): Promise<boolean> => {
      if (file === undefined) return false;
      setProblem(null);
      setReading(true);
      try {
        const text = await file.text();
        // One breath so «reading» is painted before the (synchronous) planning of a large file.
        await new Promise((resolve) => setTimeout(resolve, 0));
        const planned = planLegacyImport(text, { unknownWeightSource: weights });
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
    [weights],
  );

  const setWeights = useCallback(
    (choice: WeightChoice) => {
      setWeightsState(choice);
      if (source === null) return;
      const planned = planLegacyImport(source.text, { unknownWeightSource: choice });
      if (planned.ok) setPlan(planned.value);
    },
    [source],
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
    setPhase({ kind: "running", done: 0, total: plan.records.length });
    void navigate("/import/report");
    void applyInChunks(runtime.data.ctx, plan, { onProgress: (done, total) => setPhase({ kind: "running", done, total }) }).then(
      (result) => {
        if (result.ok) {
          setPhase({ kind: "done", summary: result.value, at: new Date(runtime.data.ctx.now()) });
          // What came in is waiting to be sent: do not wait for the next trigger.
          void runtime.sync.syncNow();
        } else setPhase({ kind: "failed", error: result.error });
      },
      (cause: unknown) => setPhase({ kind: "failed", error: { code: "write-failed", collection: "-", id: "-", reason: cause instanceof Error ? cause.message : String(cause) } }),
    );
  }, [plan, phase.kind, runtime, navigate]);

  const reset = useCallback(() => {
    setSource(null);
    setPlan(null);
    setProblem(null);
    setPhase({ kind: "idle" });
  }, []);

  const flow = useMemo<Flow>(
    () => ({ runtime, source, plan, reading, problem, weights, check, phase, choose, setWeights, start, reset }),
    [runtime, source, plan, reading, problem, weights, check, phase, choose, setWeights, start, reset],
  );
  return <FlowContext.Provider value={flow}>{children}</FlowContext.Provider>;
}

