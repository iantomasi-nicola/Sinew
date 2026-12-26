import { pathKey, printScript, type Intensity, type Step, type StepPath, type StrengthStep, type Workout, type Zone } from "@sinew/domain";
import { ActionBar, Button, Chip, Disclosure, Field, List, ListItem, SegmentedControl, Select } from "@sinew/ui";
import { useState, type CSSProperties } from "react";
import { SupportDetail } from "../../components/SupportDetail";
import { clock, parseClock, parseNumber, stepLine, stepOf, stepRows, type NewStep, type StepOp } from "./editor";
import type { TrainingFormat } from "./format";
import styles from "./Editor.module.css";
import shared from "./Training.module.css";

/** What went wrong with an edit: the sentence for the person, and the validator's own detail for support. */
export interface StepProblem {
  readonly text: string;
  readonly detail?: string;
}

const ZONES: readonly Zone[] = [1, 2, 3, 4, 5, 6, 7];
/** Past this many steps the list stops (the text is still the whole script): a hostile or huge script cannot freeze the screen. */
const MAX_ROWS = 200;

const isBlock = (step: Step): boolean => step.kind === "repeat" || step.kind === "circuit" || step.kind === "emom" || step.kind === "amrap";

export interface StepsProps {
  readonly workout: Workout;
  readonly selected: StepPath | null;
  readonly onSelect: (path: StepPath | null) => void;
  /** Applies one operation to the script; resolves to the problem, in words (and, folded, its technical detail), or `null` when it worked. */
  readonly onApply: (op: StepOp) => StepProblem | null;
  readonly format: TrainingFormat;
}

/**
 * The structure of the script as a list of steps, edited with the operations of the domain instead of typing: pick a step, then move it,
 * copy it, remove it, change its length, its intensity or its repetitions, or add a new one after it. The text follows; the parser judges.
 */
export function Steps({ workout, selected, onSelect, onApply, format }: StepsProps) {
  const { t } = format;
  const rows = stepRows(workout);
  const current = selected === null ? undefined : rows.find((r) => pathKey(r.path) === pathKey(selected));
  const [error, setError] = useState<StepProblem | null>(null);

  const apply = (op: StepOp): boolean => {
    const problem = onApply(op);
    setError(problem);
    return problem === null;
  };

  return (
    <div className={styles["steps"]}>
      <List label={t("s.list")}>
        {rows.slice(0, MAX_ROWS).map((row) => {
          const key = pathKey(row.path);
          const isSelected = current !== undefined && pathKey(current.path) === key;
          const line = stepLine(printScript({ steps: [row.step] }));
          return (
            <ListItem
              key={key}
              title={
                <button type="button" className={styles["stepButton"]} aria-pressed={isSelected} onClick={() => onSelect(isSelected ? null : row.path)} style={{ "--depth": row.depth } as CSSProperties}>
                  <span className={styles["stepText"]}>{line}</span>
                  {isBlock(row.step) && <span className={styles["stepKind"]}>{t("s.block")}</span>}
                </button>
              }
            />
          );
        })}
      </List>
      {rows.length > MAX_ROWS && <p className={shared["muted"]}>{format.tf("s.truncated", { count: String(MAX_ROWS) })}</p>}
      {current !== undefined && <StepPanel key={pathKey(current.path)} row={current} apply={apply} format={format} />}
      <AddStep after={current?.path ?? null} count={workout.steps.length} apply={apply} format={format} />
      <ScaleTime apply={apply} format={format} />
      {error !== null && (
        <>
          <p className={shared["error"]} role="alert">
            {error.text}
          </p>
          {error.detail !== undefined && <SupportDetail detail={error.detail} />}
        </>
      )}
    </div>
  );
}

function StepPanel({ row, apply, format }: { readonly row: ReturnType<typeof stepRows>[number]; readonly apply: (op: StepOp) => boolean; readonly format: TrainingFormat }) {
  const { t } = format;
  const { step, path } = row;
  const [length, setLength] = useState("");
  const [percent, setPercent] = useState("");
  const [of, setOf] = useState<"pace" | "ftp" | "hr" | "rpe">("pace");
  const [count, setCount] = useState(step.kind === "repeat" ? String(step.times) : step.kind === "circuit" ? String(step.rounds) : step.kind === "emom" || step.kind === "amrap" ? String(step.minutes) : "");
  const [times, setTimes] = useState("2");
  const [bad, setBad] = useState<string | null>(null);

  const setLengthNow = (): void => {
    setBad(null);
    if (step.kind === "interval" && "meters" in step.duration) {
      const m = parseNumber(length);
      if (m === null || m <= 0) return setBad(t("s.badNumber"));
      apply({ kind: "length", path, length: { meters: m } });
      return;
    }
    const seconds = parseClock(length);
    if (seconds === null || seconds <= 0) return setBad(t("s.badTime"));
    apply({ kind: "length", path, length: { seconds } });
  };

  const setIntensityNow = (): void => {
    setBad(null);
    const n = parseNumber(percent);
    if (n === null || n <= 0) return setBad(t("s.badNumber"));
    const intensity: Intensity = of === "rpe" ? { target: { rpe: n } } : { target: { percent: n, of } };
    apply({ kind: "intensity", path, intensity });
  };

  const intervalLike = step.kind === "interval" || step.kind === "rest";
  const lengthLabel = step.kind === "interval" && "meters" in step.duration ? t("s.meters") : t("s.length");

  return (
    <div className={styles["panel"]} role="group" aria-label={t("s.panel")}>
      <p className={styles["panelTitle"]}>{stepLine(printScript({ steps: [step] }))}</p>
      <div className={styles["panelButtons"]}>
        <Button variant="tonal" disabled={row.index === 0} onClick={() => apply({ kind: "move", path, direction: "up" })}>
          {t("s.up")}
        </Button>
        <Button variant="tonal" disabled={row.index >= row.siblings - 1} onClick={() => apply({ kind: "move", path, direction: "down" })}>
          {t("s.down")}
        </Button>
        <Button variant="tonal" onClick={() => apply({ kind: "duplicate", path })}>
          {t("s.duplicate")}
        </Button>
        {path.length > 1 && (
          <Button variant="tonal" onClick={() => apply({ kind: "out", path })}>
            {t("s.out")}
          </Button>
        )}
        {step.kind === "repeat" && (
          <Button variant="tonal" onClick={() => apply({ kind: "unwrap", path })}>
            {t("s.unwrap")}
          </Button>
        )}
      </div>

      {step.kind === "strength" && <StrengthFields step={step} path={path} apply={apply} format={format} />}

      {intervalLike && (
        <Field
          label={lengthLabel}
          value={length}
          inputMode="text"
          {...(step.kind === "rest" ? { placeholder: "1:30" } : {})}
          {...(step.kind === "interval" && "meters" in step.duration ? {} : { hint: t("s.lengthHint") })}
          onChange={(event) => setLength(event.target.value)}
          action={
            <Button variant="tonal" aria-label={t("s.applyLength")} onClick={setLengthNow}>
              {t("s.apply")}
            </Button>
          }
        />
      )}

      {step.kind === "interval" && (
        <>
          <SegmentedControl
            label={t("s.zone")}
            value={step.target === undefined ? "none" : "zone" in step.target ? String(step.target.zone) : null}
            options={[...ZONES.map((zone) => ({ value: String(zone), label: `Z${String(zone)}` })), { value: "none", label: t("s.noTarget") }]}
            onChange={(value) => {
              const zone = ZONES.find((z) => String(z) === value);
              apply({ kind: "intensity", path, intensity: zone === undefined ? null : { target: { zone } } });
            }}
          />
          <div className={styles["inline"]}>
            <label className={shared["selectRow"]}>
              {t("s.otherTarget")}
              <Select value={of} onChange={(event) => setOf(event.target.value === "ftp" || event.target.value === "hr" || event.target.value === "rpe" ? event.target.value : "pace")}>
                <option value="pace">{t("x.of.pace")}</option>
                <option value="ftp">FTP</option>
                <option value="hr">{t("x.of.hr")}</option>
                <option value="rpe">RPE</option>
              </Select>
            </label>
            <Field
              label={of === "rpe" ? "RPE" : "%"}
              value={percent}
              inputMode="decimal"
              onChange={(event) => setPercent(event.target.value)}
              action={
                <Button variant="tonal" aria-label={t("s.applyTarget")} onClick={setIntensityNow}>
                  {t("s.apply")}
                </Button>
              }
            />
          </div>
        </>
      )}

      {isBlock(step) && (
        <Field
          label={step.kind === "repeat" ? t("s.times") : step.kind === "circuit" ? t("s.rounds") : t("s.minutes")}
          value={count}
          inputMode="numeric"
          onChange={(event) => setCount(event.target.value)}
          action={
            <Button
              variant="tonal"
              aria-label={t("s.applyCount")}
              onClick={() => {
                setBad(null);
                const n = parseNumber(count);
                if (n === null || !Number.isInteger(n) || n < 1) return setBad(t("s.badCount"));
                apply({ kind: "count", path, count: n });
              }}
            >
              {t("s.apply")}
            </Button>
          }
        />
      )}

      {!isBlock(step) && (
        <Field
          label={t("s.wrapTimes")}
          value={times}
          inputMode="numeric"
          onChange={(event) => setTimes(event.target.value)}
          action={
            <Button
              variant="tonal"
              onClick={() => {
                setBad(null);
                const n = parseNumber(times);
                if (n === null || !Number.isInteger(n) || n < 1) return setBad(t("s.badCount"));
                apply({ kind: "wrap", path, times: n });
              }}
            >
              {t("s.wrap")}
            </Button>
          }
        />
      )}
      <ActionBar
        destructive={
          <Button variant="danger" onClick={() => apply({ kind: "remove", path })}>
            {t("s.remove")}
          </Button>
        }
      />
      {bad !== null && (
        <p className={shared["error"]} role="alert">
          {bad}
        </p>
      )}
    </div>
  );
}

/** The sets, reps, load and rest of a strength step, written in numbers; an empty load or rest takes it off (the parser judges the rest). */
function StrengthFields({ step, path, apply, format }: { readonly step: StrengthStep; readonly path: StepPath; readonly apply: (op: StepOp) => boolean; readonly format: TrainingFormat }) {
  const { t } = format;
  const repsFixed = typeof step.reps === "number";
  const kgEditable = step.load === undefined || "kg" in step.load;
  const [sets, setSets] = useState(String(step.sets));
  const [reps, setReps] = useState(typeof step.reps === "number" ? String(step.reps) : "");
  const [load, setLoad] = useState(step.load !== undefined && "kg" in step.load ? String(step.load.kg) : "");
  const [rest, setRest] = useState(step.restSeconds === undefined ? "" : clock(step.restSeconds));
  const [bad, setBad] = useState<string | null>(null);

  const save = (): void => {
    setBad(null);
    const s = parseNumber(sets);
    const r = repsFixed ? parseNumber(reps) : 1;
    if (s === null || r === null || !Number.isInteger(s) || !Number.isInteger(r) || s < 1 || r < 1) return setBad(t("s.badStrength"));
    let kg: number | null | undefined;
    if (kgEditable) {
      kg = load.trim() === "" ? null : parseNumber(load);
      if (kg === undefined) return setBad(t("s.badNumber"));
    }
    let restSeconds: number | null = null;
    if (rest.trim() !== "") {
      const parsed = parseClock(rest);
      if (parsed === null || parsed <= 0) return setBad(t("s.badTime"));
      restSeconds = parsed;
    }
    apply({ kind: "strength", path, patch: { sets: s, ...(repsFixed ? { reps: r } : {}), ...(kgEditable ? { load: kg === null || kg === undefined ? null : { kg } } : {}), restSeconds } });
  };

  return (
    <>
      <div className={shared["pair"]}>
        <Field label={t("s.sets")} value={sets} inputMode="numeric" onChange={(event) => setSets(event.target.value)} />
        {repsFixed && <Field label={t("s.reps")} value={reps} inputMode="numeric" onChange={(event) => setReps(event.target.value)} />}
      </div>
      <div className={shared["pair"]}>
        {kgEditable && <Field label={t("s.load")} value={load} inputMode="decimal" hint={t("log.optional")} onChange={(event) => setLoad(event.target.value)} />}
        <Field label={t("s.rest")} value={rest} hint={`${t("log.optional")} · ${t("s.lengthHint")}`} onChange={(event) => setRest(event.target.value)} />
      </div>
      <ActionBar primary={<Button variant="tonal" onClick={save}>{t("s.applyStrength")}</Button>} />
      {bad !== null && (
        <p className={shared["error"]} role="alert">
          {bad}
        </p>
      )}
    </>
  );
}

const SCALES = [0.8, 0.9, 1.1, 1.2] as const;

/** The whole script's time up or down by a step of 10 %, with the rounding said: strength, EMOM and AMRAP stay as prescribed. */
function ScaleTime({ apply, format }: { readonly apply: (op: StepOp) => boolean; readonly format: TrainingFormat }) {
  const { t, tf } = format;
  return (
    <Disclosure title={t("s.scale")}>
      <div className={styles["panel"]}>
        <p className={shared["muted"]}>{t("s.scaleNote")}</p>
        <div className={shared["choices"]} role="group" aria-label={t("s.scale")}>
          {SCALES.map((factor) => (
            <Button key={factor} variant="tonal" onClick={() => apply({ kind: "scale", factor, roundSeconds: 15 })}>
              {tf("s.scaleBy", { percent: `${factor > 1 ? "+" : "−"}${String(Math.round(Math.abs(factor - 1) * 100))}` })}
            </Button>
          ))}
        </div>
      </div>
    </Disclosure>
  );
}

function AddStep({ after, count, apply, format }: { readonly after: StepPath | null; readonly count: number; readonly apply: (op: StepOp) => boolean; readonly format: TrainingFormat }) {
  const { t } = format;
  const [kind, setKind] = useState<NewStep["kind"]>("interval");
  const [length, setLength] = useState("5:00");
  const [zone, setZone] = useState<Zone | null>(2);
  const [exercise, setExercise] = useState("");
  const [sets, setSets] = useState("3");
  const [reps, setReps] = useState("8");
  const [bad, setBad] = useState<string | null>(null);

  const add = (): void => {
    setBad(null);
    let input: NewStep;
    if (kind === "strength") {
      const s = parseNumber(sets);
      const r = parseNumber(reps);
      if (exercise.trim() === "" || s === null || r === null || !Number.isInteger(s) || !Number.isInteger(r) || s < 1 || r < 1) return setBad(t("s.badStrength"));
      input = { kind, exercise, sets: s, reps: r };
    } else {
      const seconds = parseClock(length);
      if (seconds === null || seconds <= 0) return setBad(t("s.badTime"));
      input = kind === "rest" ? { kind, seconds } : { kind, seconds, zone };
    }
    const at: StepPath = after === null ? [count] : [...after.slice(0, -1), (after[after.length - 1] ?? 0) + 1];
    if (apply({ kind: "insert", at, step: stepOf(input) })) setBad(null);
  };

  return (
    <Disclosure title={t("s.add")}>
      <div className={styles["panel"]}>
        <p className={shared["muted"]}>{after === null ? t("s.addEnd") : t("s.addAfter")}</p>
        <div className={shared["choices"]} role="group" aria-label={t("s.kind")}>
          <Chip selected={kind === "interval"} onToggle={() => setKind("interval")}>
            {t("s.kind.interval")}
          </Chip>
          <Chip selected={kind === "rest"} onToggle={() => setKind("rest")}>
            {t("s.kind.rest")}
          </Chip>
          <Chip selected={kind === "strength"} onToggle={() => setKind("strength")}>
            {t("s.kind.strength")}
          </Chip>
        </div>
        {kind !== "strength" ? (
          <>
            <Field label={t("s.length")} value={length} hint={t("s.lengthHint")} onChange={(event) => setLength(event.target.value)} />
            {kind === "interval" && (
              <SegmentedControl
                label={t("s.zone")}
                value={zone === null ? "none" : String(zone)}
                options={[...ZONES.map((z) => ({ value: String(z), label: `Z${String(z)}` })), { value: "none", label: t("s.noTarget") }]}
                onChange={(value) => setZone(ZONES.find((z) => String(z) === value) ?? null)}
              />
            )}
          </>
        ) : (
          <>
            <Field label={t("s.exercise")} value={exercise} onChange={(event) => setExercise(event.target.value)} />
            <div className={shared["pair"]}>
              <Field label={t("s.sets")} value={sets} inputMode="numeric" onChange={(event) => setSets(event.target.value)} />
              <Field label={t("s.reps")} value={reps} inputMode="numeric" onChange={(event) => setReps(event.target.value)} />
            </div>
          </>
        )}
        <ActionBar primary={<Button onClick={add}>{t("s.addButton")}</Button>} />
        {bad !== null && (
          <p className={shared["error"]} role="alert">
            {bad}
          </p>
        )}
      </div>
    </Disclosure>
  );
}
