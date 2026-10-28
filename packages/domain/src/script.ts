import { err, ok, type Result } from "./result";

/**
 * The workout script: a small text language for endurance, strength and calisthenics sessions, parsed into a typed AST.
 * Every quantity is explicit SI (seconds, metres, kilograms); nothing downstream re-parses strings.
 *
 *   # Tempo run                          optional title, first line only
 *   10m Z1 "warm-up"                     interval: duration (1h30m, 90s) or distance (400mtr, 1.5km), target, label
 *   5x (3m 95% pace, 2m Z1)              repeat; steps are separated by newline, comma, slash or semicolon
 *   10m 60-80% ftp                       ramp; targets: Z1..Z7, N% pace|ftp|hr, rpe N
 *   rest 90s                             rest
 *   3x8 Pull-up +10kg rir 2 rest 90s     strength: sets x reps (or 3x30s hold), load, rir, rest, "note"
 *   emom 12m (...) / amrap 15m (...) / circuit 3x (...)
 *
 * The parser is hand written (no regular expression can backtrack), never throws, and reports every problem it finds.
 */

export type Zone = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type IntervalDuration = Readonly<{ seconds: number }> | Readonly<{ meters: number }>;
export type IntensityTarget =
  | Readonly<{ zone: Zone }>
  | Readonly<{ percent: number; of: "ftp" | "pace" | "hr" }>
  | Readonly<{ rpe: number }>;
export type StrengthLoad = Readonly<{ kg: number }> | Readonly<{ percentOf1RM: number }> | Readonly<{ bodyweight: true }>;

export type IntervalStep = Readonly<{
  kind: "interval";
  label?: string;
  duration: IntervalDuration;
  target?: IntensityTarget;
  /** Percent of `target.of` at the start and at the end. Only with a percent target, whose `percent` equals `ramp.to`. */
  ramp?: Readonly<{ from: number; to: number }>;
}>;
export type RestStep = Readonly<{ kind: "rest"; seconds: number }>;
export type StrengthStep = Readonly<{
  kind: "strength";
  exercise: string;
  sets: number;
  reps: number | Readonly<{ seconds: number }>;
  load?: StrengthLoad;
  restSeconds?: number;
  rir?: number;
  notes?: string;
}>;
export type RepeatStep = Readonly<{ kind: "repeat"; times: number; steps: readonly Step[] }>;
export type TimedBlockStep = Readonly<{ kind: "emom" | "amrap"; minutes: number; steps: readonly Step[] }>;
export type CircuitStep = Readonly<{ kind: "circuit"; rounds: number; steps: readonly Step[] }>;
export type Step = IntervalStep | RestStep | StrengthStep | RepeatStep | TimedBlockStep | CircuitStep;

export type Workout = Readonly<{ title?: string; steps: readonly Step[] }>;
export type ParseIssue = Readonly<{ line: number; column: number; message: string }>;

export const SCRIPT_LIMITS = {
  maxDepth: 8,
  maxTimes: 1000,
  maxTotalRepeats: 10000,
  maxInputLength: 100000,
  maxLineLength: 2000,
  maxIssues: 100,
} as const;

const MAX_TEXT = 200;
const MAX_NAME = 80;
const MAX_SECONDS = 86400;
const MAX_METERS = 1000000;
const MAX_KG = 1000;
const MAX_PERCENT = 500;
const MAX_RIR = 10;

// ---------------------------------------------------------------------------------------------------------- lexer

type Token = Readonly<{ kind: "word" | "string" | "sep" | "open" | "close" | "eof"; text: string; line: number; column: number }>;

const isSpace = (ch: string): boolean => ch === " " || ch === "\t" || ch === "\r";
const isDelimiter = (ch: string): boolean => isSpace(ch) || ch === "(" || ch === ")" || ch === "," || ch === ";" || ch === "/" || ch === '"';

function preScan(text: string, issues: ParseIssue[]): void {
  if (text.length > SCRIPT_LIMITS.maxInputLength) {
    issues.push({ line: 1, column: 1, message: `The script is too long (max ${SCRIPT_LIMITS.maxInputLength} characters).` });
    return;
  }
  const lines = text.split("\n");
  for (let i = 0; i < lines.length && issues.length < SCRIPT_LIMITS.maxIssues; i++) {
    const line = lines[i] ?? "";
    if (line.length > SCRIPT_LIMITS.maxLineLength) {
      issues.push({ line: i + 1, column: SCRIPT_LIMITS.maxLineLength + 1, message: `Line too long (max ${SCRIPT_LIMITS.maxLineLength} characters).` });
      continue;
    }
    for (let c = 0; c < line.length; c++) {
      const code = line.charCodeAt(c);
      if ((code < 32 && code !== 9 && code !== 13) || code === 127) {
        issues.push({ line: i + 1, column: c + 1, message: "Control characters are not allowed." });
        break;
      }
    }
  }
}

type Lexed = Readonly<{ tokens: readonly Token[]; title: Token | null }>;

function tokenize(text: string, issues: ParseIssue[]): Lexed {
  const tokens: Token[] = [];
  let title: Token | null = null;
  let started = false;
  const lines = text.split("\n");
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li] ?? "";
    const lineNo = li + 1;
    let c = 0;
    if (!started) {
      while (c < line.length && isSpace(line[c] ?? "")) c++;
      if (c < line.length) {
        started = true;
        if (line[c] === "#") {
          title = { kind: "word", text: line.slice(c + 1).trim(), line: lineNo, column: c + 1 };
          continue;
        }
      }
    }
    while (c < line.length) {
      const ch = line[c] ?? "";
      const column = c + 1;
      if (isSpace(ch)) {
        c++;
      } else if (ch === "(") {
        tokens.push({ kind: "open", text: ch, line: lineNo, column });
        c++;
      } else if (ch === ")") {
        tokens.push({ kind: "close", text: ch, line: lineNo, column });
        c++;
      } else if (ch === "," || ch === ";" || ch === "/") {
        tokens.push({ kind: "sep", text: ch, line: lineNo, column });
        c++;
      } else if (ch === '"') {
        let value = "";
        let closed = false;
        c++;
        while (c < line.length) {
          const q = line[c] ?? "";
          if (q === "\\") {
            const e = line[c + 1];
            if (e === '"' || e === "\\") {
              value += e;
              c += 2;
            } else {
              issues.push({ line: lineNo, column: c + 1, message: 'Unknown escape: use \\" or \\\\ inside quotes.' });
              c += 2;
            }
          } else if (q === '"') {
            closed = true;
            c++;
            break;
          } else {
            value += q;
            c++;
          }
        }
        if (!closed) issues.push({ line: lineNo, column, message: "Unterminated quote: add the closing \"." });
        if (value.length > MAX_TEXT) issues.push({ line: lineNo, column, message: `Text too long (max ${MAX_TEXT} characters).` });
        tokens.push({ kind: "string", text: value, line: lineNo, column });
      } else {
        const start = c;
        while (c < line.length && !isDelimiter(line[c] ?? "")) c++;
        tokens.push({ kind: "word", text: line.slice(start, c), line: lineNo, column });
      }
    }
    tokens.push({ kind: "sep", text: "\n", line: lineNo, column: line.length + 1 });
  }
  tokens.push({ kind: "eof", text: "", line: lines.length, column: (lines[lines.length - 1] ?? "").length + 1 });
  return { tokens, title };
}

// ------------------------------------------------------------------------------------------- word-level parsers

const TIME_WORD = /^(?:(\d{1,6})h)?(?:(\d{1,6})m)?(?:(\d{1,6})s)?$/i;
const DISTANCE_WORD = /^(\d{1,7})(?:\.(\d{1,3}))?(mtr|km)$/i;
const DECIMAL = "\\d{1,6}(?:\\.\\d{1,2})?";
const PERCENT_WORD = new RegExp(`^(${DECIMAL})%$`);
const RAMP_WORD = new RegExp(`^(${DECIMAL})-(${DECIMAL})%$`);
const KG_WORD = new RegExp(`^([+-]?)(${DECIMAL})kg$`, "i");
const ONE_RM_WORD = new RegExp(`^(${DECIMAL})%1rm$`, "i");
const DECIMAL_WORD = new RegExp(`^${DECIMAL}$`);
const COUNT_X_WORD = /^(\d{1,7})x$/i;
const SETS_WORD = /^(\d{1,7})x(\d{1,7})(s?)$/i;
const ZONE_WORD = /^z(\d{1,3})$/i;

function parseTimeWord(text: string): number | null {
  const m = TIME_WORD.exec(text);
  if (m === null || (m[1] === undefined && m[2] === undefined && m[3] === undefined)) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

function parseDistanceWord(text: string): Readonly<{ meters: number }> | "decimal-metres" | null {
  const m = DISTANCE_WORD.exec(text);
  if (m === null) return null;
  const whole = Number(m[1]);
  const frac = m[2];
  if ((m[3] ?? "").toLowerCase() === "mtr") return frac === undefined ? { meters: whole } : "decimal-metres";
  return { meters: whole * 1000 + (frac === undefined ? 0 : Number(frac.padEnd(3, "0"))) };
}

const quote = (text: string): string => `"${text.length > 24 ? `${text.slice(0, 24)}...` : text}"`;
const isRestWord = (t: Token | undefined): boolean => t !== undefined && t.kind === "word" && t.text.toLowerCase() === "rest";

function isModifierWord(text: string): boolean {
  const lower = text.toLowerCase();
  return lower === "bw" || lower === "rir" || lower === "rest" || KG_WORD.test(text) || ONE_RM_WORD.test(text);
}

// ----------------------------------------------------------------------------------------------------- the parser

function parseTokens(tokens: readonly Token[], issues: ParseIssue[]): Step[] {
  let pos = 0;
  const peek = (offset = 0): Token => tokens[pos + offset] ?? (tokens[tokens.length - 1] as Token);
  const report = (at: Token, message: string): void => {
    if (issues.length < SCRIPT_LIMITS.maxIssues) issues.push({ line: at.line, column: at.column, message });
  };

  function skipGroup(open: Token): void {
    let level = 1;
    while (peek().kind !== "eof") {
      const k = peek().kind;
      pos++;
      if (k === "open") level++;
      else if (k === "close" && --level === 0) return;
    }
    report(open, "Missing ')' for this block.");
  }

  function skipStatement(): void {
    for (;;) {
      const t = peek();
      if (t.kind === "sep" || t.kind === "close" || t.kind === "eof") return;
      pos++;
      if (t.kind === "open") skipGroup(t);
    }
  }

  function parseSteps(depth: number, multiplier: number, open: Token | null): Step[] {
    const steps: Step[] = [];
    for (;;) {
      const t = peek();
      if (t.kind === "sep") {
        pos++;
      } else if (t.kind === "eof") {
        if (open !== null) report(open, "Missing ')' for this block.");
        return steps;
      } else if (t.kind === "close") {
        pos++;
        if (open !== null) return steps;
        report(t, "Unmatched ')'.");
      } else {
        const step = parseStatement(depth, multiplier);
        if (step !== null) steps.push(step);
      }
    }
  }

  function parseStatement(depth: number, multiplier: number): Step | null {
    const head = peek();
    if (head.kind === "open") {
      report(head, "Unexpected '('. A block starts with 'Nx (', 'emom 10m (', 'amrap 10m (' or 'circuit 3x ('.");
      skipStatement();
      return null;
    }
    const lower = head.text.toLowerCase();
    if (head.kind === "word" && (lower === "emom" || lower === "amrap" || lower === "circuit" || (COUNT_X_WORD.test(lower) && peek(1).kind === "open"))) {
      return parseBlock(depth, multiplier);
    }
    const toks: Token[] = [];
    while (peek().kind === "word" || peek().kind === "string") {
      toks.push(peek());
      pos++;
    }
    if (peek().kind === "open") {
      report(peek(), "Unexpected '('. Blocks need a header such as '5x (' in front of the bracket.");
      skipStatement();
      return null;
    }
    return interpretSimple(toks);
  }

  function parseBlock(depth: number, multiplier: number): Step | null {
    const head = peek();
    pos++;
    const word = head.text.toLowerCase();
    let kind: "repeat" | "emom" | "amrap" | "circuit" = "repeat";
    let count = 0;
    let valid = true;
    if (word === "emom" || word === "amrap") {
      kind = word;
      const arg = peek();
      const m = arg.kind === "word" ? /^(\d{1,6})m$/i.exec(arg.text) : null;
      if (m === null) {
        report(arg.kind === "word" ? arg : head, `${word} needs a length in whole minutes, for example '${word} 12m ('.`);
        valid = false;
      } else {
        count = Number(m[1]);
        if (count < 1 || count > 600) {
          report(arg, "Minutes must be between 1 and 600.");
          valid = false;
        }
        pos++;
      }
    } else {
      if (word === "circuit") {
        kind = "circuit";
        const arg = peek();
        const m = arg.kind === "word" ? COUNT_X_WORD.exec(arg.text) : null;
        if (m === null) {
          report(arg.kind === "word" ? arg : head, "circuit needs a number of rounds, for example 'circuit 3x ('.");
          valid = false;
        } else {
          count = Number(m[1]);
          pos++;
        }
      } else {
        count = Number(COUNT_X_WORD.exec(word)?.[1] ?? 0);
      }
      if (valid && (count < 1 || count > SCRIPT_LIMITS.maxTimes)) {
        report(head, `Repetitions must be between 1 and ${SCRIPT_LIMITS.maxTimes}.`);
        valid = false;
      }
    }
    const open = peek();
    if (open.kind !== "open") {
      if (valid) report(open.kind === "eof" || open.kind === "sep" ? head : open, "Expected '(' on the same line to open the block.");
      skipStatement();
      return null;
    }
    pos++;
    if (depth + 1 > SCRIPT_LIMITS.maxDepth) {
      report(open, `Blocks are nested too deeply (max ${SCRIPT_LIMITS.maxDepth} levels).`);
      skipGroup(open);
      return null;
    }
    const nextMultiplier = kind === "repeat" || kind === "circuit" ? multiplier * (valid ? count : 1) : multiplier;
    if (valid && nextMultiplier > SCRIPT_LIMITS.maxTotalRepeats) {
      report(head, `Too many repetitions overall (max ${SCRIPT_LIMITS.maxTotalRepeats} with nested repeats).`);
      skipGroup(open);
      return null;
    }
    const issuesBefore = issues.length;
    const steps = parseSteps(depth + 1, nextMultiplier, open);
    const after = peek();
    if (after.kind === "word" || after.kind === "string" || after.kind === "open") {
      report(after, "Unexpected text after ')'. Put a new step on a new line or separate with a comma.");
      skipStatement();
      return null;
    }
    if (steps.length === 0) {
      if (issues.length === issuesBefore) report(open, "Empty block: add at least one step.");
      return null;
    }
    if (!valid) return null;
    if (kind === "repeat") return { kind, times: count, steps };
    if (kind === "circuit") return { kind, rounds: count, steps };
    return { kind, minutes: count, steps };
  }

  function interpretSimple(toks: readonly Token[]): Step | null {
    const head = toks[0];
    if (head === undefined) return null;
    if (head.kind === "string") {
      report(head, "A step cannot start with text. Start with a duration (10m), a distance (400mtr), 'rest' or sets x reps (3x8).");
      return null;
    }
    const lower = head.text.toLowerCase();
    if (lower === "rest") return interpretRest(toks, 1);
    if (SETS_WORD.test(head.text)) return interpretStrength(toks);
    if (COUNT_X_WORD.test(head.text)) {
      report(head, `Expected '(' after ${head.text} to open a repeated block, or write sets and reps such as 3x8.`);
      return null;
    }
    if (parseDistanceWord(head.text) !== null || parseTimeWord(head.text) !== null) {
      if (isRestWord(toks[1])) return interpretRest(toks, 0);
      return interpretInterval(toks);
    }
    report(head, `Unknown step ${quote(head.text)}. Start with a duration (10m), a distance (400mtr), 'rest' or sets x reps (3x8).`);
    return null;
  }

  function seconds(tok: Token | undefined, at: Token, what: string): number | null {
    if (tok === undefined || tok.kind !== "word") {
      report(tok ?? at, `${what} needs a duration such as 90s or 2m.`);
      return null;
    }
    const s = parseTimeWord(tok.text);
    if (s === null) {
      report(tok, `${quote(tok.text)} is not a duration. Use h, m and s, for example 90s, 2m or 1h30m.`);
      return null;
    }
    if (s < 1 || s > MAX_SECONDS) {
      report(tok, `Duration must be between 1 second and 24 hours.`);
      return null;
    }
    return s;
  }

  function interpretRest(toks: readonly Token[], durationIndex: number): Step | null {
    const head = toks[0] as Token;
    const dur = toks[durationIndex];
    const s = seconds(dur, head, "rest");
    const extra = toks[2];
    if (extra !== undefined) {
      report(extra, `Unexpected ${quote(extra.text)} after the rest.`);
      return null;
    }
    return s === null ? null : { kind: "rest", seconds: s };
  }

  function interpretInterval(toks: readonly Token[]): Step | null {
    const head = toks[0] as Token;
    const dist = parseDistanceWord(head.text);
    let duration: IntervalDuration;
    if (dist === "decimal-metres") {
      report(head, "Metres must be whole numbers (use km for decimals, for example 1.5km).");
      return null;
    } else if (dist !== null) {
      if (dist.meters < 1 || dist.meters > MAX_METERS) {
        report(head, "Distance must be between 1 metre and 1000 km.");
        return null;
      }
      duration = { meters: dist.meters };
    } else {
      const s = seconds(head, head, "interval");
      if (s === null) return null;
      duration = { seconds: s };
    }
    let good = true;
    let target: IntensityTarget | undefined;
    let ramp: { from: number; to: number } | undefined;
    let label: string | undefined;
    let i = 1;
    const t = toks[i];
    if (t !== undefined && t.kind === "word") {
      const lowerT = t.text.toLowerCase();
      const zone = ZONE_WORD.exec(t.text);
      const percent = PERCENT_WORD.exec(t.text);
      const rampMatch = RAMP_WORD.exec(t.text);
      if (zone !== null) {
        const z = Number(zone[1]);
        if (z >= 1 && z <= 7) target = { zone: z as Zone };
        else {
          report(t, "Zone must be Z1 to Z7.");
          good = false;
        }
        i++;
      } else if (percent !== null || rampMatch !== null) {
        const unit = toks[i + 1];
        const unitText = unit !== undefined && unit.kind === "word" ? unit.text.toLowerCase() : "";
        const from = Number(rampMatch?.[1] ?? 0);
        const to = Number(rampMatch?.[2] ?? percent?.[1] ?? 0);
        if (unitText !== "ftp" && unitText !== "pace" && unitText !== "hr") {
          report(unit ?? t, "After a percentage write ftp, pace or hr, for example '95% pace'.");
          good = false;
        } else if (to <= 0 || to > MAX_PERCENT || (rampMatch !== null && (from <= 0 || from > MAX_PERCENT))) {
          report(t, `Percentage must be above 0 and at most ${MAX_PERCENT}.`);
          good = false;
        } else {
          target = { percent: to, of: unitText };
          if (rampMatch !== null) ramp = { from, to };
        }
        i += 2;
      } else if (lowerT === "rpe") {
        const n = toks[i + 1];
        const value = n !== undefined && n.kind === "word" && DECIMAL_WORD.test(n.text) ? Number(n.text) : -1;
        if (value < 1 || value > 10) {
          report(n ?? t, "rpe needs a number from 1 to 10.");
          good = false;
        } else {
          target = { rpe: value };
        }
        i += 2;
      }
    }
    const l = toks[i];
    if (l !== undefined && l.kind === "string") {
      label = l.text;
      i++;
    }
    const extra = toks[i];
    if (extra !== undefined) {
      report(extra, `Unexpected ${quote(extra.text)}. After the duration expect a target (Z3, 95% pace, rpe 7) and an optional "label".`);
      good = false;
    }
    if (!good) return null;
    return {
      kind: "interval",
      ...(label !== undefined ? { label } : {}),
      duration,
      ...(target !== undefined ? { target } : {}),
      ...(ramp !== undefined ? { ramp } : {}),
    };
  }

  function interpretStrength(toks: readonly Token[]): Step | null {
    const head = toks[0] as Token;
    const m = SETS_WORD.exec(head.text) as RegExpExecArray;
    const sets = Number(m[1]);
    const amount = Number(m[2]);
    const isHold = (m[3] ?? "") !== "";
    let good = true;
    if (sets < 1 || sets > SCRIPT_LIMITS.maxTimes) {
      report(head, `Sets must be between 1 and ${SCRIPT_LIMITS.maxTimes}.`);
      good = false;
    }
    if (isHold ? amount < 1 || amount > MAX_SECONDS : amount < 1 || amount > SCRIPT_LIMITS.maxTimes) {
      report(head, isHold ? "Hold time must be between 1 second and 24 hours." : `Reps must be between 1 and ${SCRIPT_LIMITS.maxTimes}.`);
      good = false;
    }
    let i = 1;
    const nameWords: string[] = [];
    while (i < toks.length) {
      const t = toks[i] as Token;
      if (t.kind !== "word" || isModifierWord(t.text)) break;
      nameWords.push(t.text);
      i++;
    }
    const exercise = nameWords.join(" ");
    if (exercise === "") {
      report(toks[i] ?? head, "Missing exercise name after the sets and reps, for example '3x8 Pull-up'.");
      good = false;
    } else if (exercise.length > MAX_NAME) {
      report(toks[1] ?? head, `Exercise name too long (max ${MAX_NAME} characters).`);
      good = false;
    }
    let load: StrengthLoad | undefined;
    let restSeconds: number | undefined;
    let rir: number | undefined;
    let notes: string | undefined;
    while (i < toks.length) {
      const t = toks[i] as Token;
      if (t.kind === "string") {
        if (notes !== undefined) report(t, "Only one note per exercise.");
        else notes = t.text;
        i++;
        continue;
      }
      const lower = t.text.toLowerCase();
      const kg = KG_WORD.exec(t.text);
      const rm = ONE_RM_WORD.exec(t.text);
      if (kg !== null || rm !== null || lower === "bw") {
        if (load !== undefined) {
          report(t, "The load is already set for this exercise.");
          good = false;
        } else if (kg !== null) {
          const value = Number(kg[2]);
          if (value > MAX_KG) {
            report(t, `Load must be at most ${MAX_KG} kg.`);
            good = false;
          } else {
            load = { kg: kg[1] === "-" && value !== 0 ? -value : value };
          }
        } else if (rm !== null) {
          const value = Number(rm[1]);
          if (value <= 0 || value > MAX_PERCENT) {
            report(t, `%1RM must be above 0 and at most ${MAX_PERCENT}.`);
            good = false;
          } else {
            load = { percentOf1RM: value };
          }
        } else {
          load = { bodyweight: true };
        }
        i++;
      } else if (lower === "rir") {
        const n = toks[i + 1];
        const value = n !== undefined && n.kind === "word" && DECIMAL_WORD.test(n.text) ? Number(n.text) : -1;
        if (value < 0 || value > MAX_RIR) {
          report(n ?? t, `rir needs a number from 0 to ${MAX_RIR}.`);
          good = false;
        } else if (rir !== undefined) {
          report(t, "rir is already set for this exercise.");
          good = false;
        } else {
          rir = value;
        }
        i += 2;
      } else if (lower === "rest") {
        const s = seconds(toks[i + 1], t, "rest");
        if (s === null) good = false;
        else if (restSeconds !== undefined) {
          report(t, "rest is already set for this exercise.");
          good = false;
        } else restSeconds = s;
        i += 2;
      } else {
        report(t, `Unexpected ${quote(t.text)}. After the exercise name use a load (+10kg, 70%1RM, bw), rir N, rest 90s or a "note".`);
        good = false;
        i++;
      }
    }
    if (!good) return null;
    return {
      kind: "strength",
      exercise,
      sets,
      reps: isHold ? { seconds: amount } : amount,
      ...(load !== undefined ? { load } : {}),
      ...(restSeconds !== undefined ? { restSeconds } : {}),
      ...(rir !== undefined ? { rir } : {}),
      ...(notes !== undefined ? { notes } : {}),
    };
  }

  return parseSteps(0, 1, null);
}

/** Parses a script. Never throws; on failure it returns every problem found, with 1-based line and column. */
export function parseScript(text: string): Result<Workout, readonly ParseIssue[]> {
  const issues: ParseIssue[] = [];
  preScan(text, issues);
  if (issues.length > 0) return err(issues);
  const { tokens, title } = tokenize(text, issues);
  let titleText: string | undefined;
  if (title !== null) {
    if (title.text === "") issues.push({ line: title.line, column: title.column, message: "The title after # is empty." });
    else if (title.text.length > MAX_TEXT) issues.push({ line: title.line, column: title.column, message: `Title too long (max ${MAX_TEXT} characters).` });
    else titleText = title.text;
  }
  const steps = parseTokens(tokens, issues);
  if (issues.length === 0 && steps.length === 0) issues.push({ line: 1, column: 1, message: "The script has no steps." });
  if (issues.length > 0) {
    return err([...issues].sort((a, b) => a.line - b.line || a.column - b.column).slice(0, SCRIPT_LIMITS.maxIssues));
  }
  return ok(titleText === undefined ? { steps } : { title: titleText, steps });
}

// ---------------------------------------------------------------------------------------------------------- printer

function printSeconds(total: number): string {
  const s = total % 60;
  const m = ((total - s) / 60) % 60;
  const h = (total - s - m * 60) / 3600;
  return `${h > 0 ? `${h}h` : ""}${m > 0 ? `${m}m` : ""}${s > 0 ? `${s}s` : ""}`;
}

const printText = (value: string): string => `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;

function printStep(step: Step, indent: string, out: string[]): void {
  switch (step.kind) {
    case "interval": {
      const parts: string[] = [];
      parts.push("meters" in step.duration ? (step.duration.meters % 1000 === 0 ? `${step.duration.meters / 1000}km` : `${step.duration.meters}mtr`) : printSeconds(step.duration.seconds));
      const t = step.target;
      if (t !== undefined) {
        if ("zone" in t) parts.push(`Z${t.zone}`);
        else if ("percent" in t) parts.push(step.ramp !== undefined ? `${step.ramp.from}-${step.ramp.to}% ${t.of}` : `${t.percent}% ${t.of}`);
        else parts.push(`rpe ${t.rpe}`);
      }
      if (step.label !== undefined) parts.push(printText(step.label));
      out.push(indent + parts.join(" "));
      return;
    }
    case "rest":
      out.push(`${indent}rest ${printSeconds(step.seconds)}`);
      return;
    case "strength": {
      const parts: string[] = [`${step.sets}x${typeof step.reps === "number" ? step.reps : `${step.reps.seconds}s`}`, step.exercise];
      const l = step.load;
      if (l !== undefined) {
        if ("kg" in l) parts.push(`${l.kg > 0 ? "+" : ""}${l.kg}kg`);
        else if ("percentOf1RM" in l) parts.push(`${l.percentOf1RM}%1RM`);
        else parts.push("bw");
      }
      if (step.rir !== undefined) parts.push(`rir ${step.rir}`);
      if (step.restSeconds !== undefined) parts.push(`rest ${printSeconds(step.restSeconds)}`);
      if (step.notes !== undefined) parts.push(printText(step.notes));
      out.push(indent + parts.join(" "));
      return;
    }
    case "repeat":
    case "emom":
    case "amrap":
    case "circuit": {
      const header =
        step.kind === "repeat" ? `${step.times}x` : step.kind === "circuit" ? `circuit ${step.rounds}x` : `${step.kind} ${step.minutes}m`;
      out.push(`${indent}${header} (`);
      for (const inner of step.steps) printStep(inner, `${indent}  `, out);
      out.push(`${indent})`);
      return;
    }
  }
}

/** The canonical text of a workout: `parseScript(printScript(w))` gives back `w` for every valid workout. */
export function printScript(workout: Workout): string {
  const out: string[] = [];
  if (workout.title !== undefined) out.push(`# ${workout.title}`);
  for (const step of workout.steps) printStep(step, "", out);
  return `${out.join("\n")}\n`;
}

// ------------------------------------------------------------------------------------------- duration and preview

export type ScriptTimeOptions = Readonly<{
  /** Rest after a strength set that declares none. Without it such rests count as unknown. */
  defaultRestSeconds?: number;
  /** Time under load of one rep. Without it the work time of a reps-based set is unknown. */
  secondsPerRep?: number;
  /** Time to cover 1 km. Without it the time of a distance interval is unknown. */
  secondsPerKm?: number;
}>;

export type WorkoutDuration = Readonly<{ seconds: number; exact: boolean }>;

const EXACT_ZERO: WorkoutDuration = { seconds: 0, exact: true };
const sum = (a: WorkoutDuration, b: WorkoutDuration): WorkoutDuration => ({ seconds: a.seconds + b.seconds, exact: a.exact && b.exact });
const times = (a: WorkoutDuration, n: number): WorkoutDuration => ({ seconds: a.seconds * n, exact: a.exact });

/** Seconds of one interval; `null` for a distance without `secondsPerKm`. */
export function intervalSeconds(step: IntervalStep, options: ScriptTimeOptions): number | null {
  if ("seconds" in step.duration) return step.duration.seconds;
  return options.secondsPerKm === undefined ? null : (step.duration.meters / 1000) * options.secondsPerKm;
}

/** Work seconds of one set; `null` for a reps-based set without `secondsPerRep`. */
export function setWorkSeconds(step: StrengthStep, options: ScriptTimeOptions): number | null {
  if (typeof step.reps !== "number") return step.reps.seconds;
  return options.secondsPerRep === undefined ? null : step.reps * options.secondsPerRep;
}

function stepsDuration(steps: readonly Step[], options: ScriptTimeOptions): WorkoutDuration {
  let total = EXACT_ZERO;
  for (const step of steps) total = sum(total, stepDuration(step, options));
  return total;
}

function stepDuration(step: Step, options: ScriptTimeOptions): WorkoutDuration {
  switch (step.kind) {
    case "interval": {
      const s = intervalSeconds(step, options);
      return s === null ? { seconds: 0, exact: false } : { seconds: s, exact: true };
    }
    case "rest":
      return { seconds: step.seconds, exact: true };
    case "strength": {
      const work = setWorkSeconds(step, options);
      const rest = step.restSeconds ?? options.defaultRestSeconds ?? null;
      return { seconds: step.sets * ((work ?? 0) + (rest ?? 0)), exact: work !== null && rest !== null };
    }
    case "repeat":
      return times(stepsDuration(step.steps, options), step.times);
    case "circuit":
      return times(stepsDuration(step.steps, options), step.rounds);
    case "emom":
    case "amrap":
      return { seconds: step.minutes * 60, exact: true };
  }
}

/**
 * Total time of a workout. `exact` is false whenever a piece is unknown (a reps-based set without `secondsPerRep`,
 * a set without rest and no `defaultRestSeconds`, a distance without `secondsPerKm`): unknown pieces count as zero, never as a guess.
 * A strength rest counts after every set of its step, the last one included.
 */
export function workoutDuration(workout: Workout, options: ScriptTimeOptions = {}): WorkoutDuration {
  return stepsDuration(workout.steps, options);
}

export type PreviewBar = Readonly<{
  startSeconds: number;
  durationSeconds: number;
  /** 0..1, for drawing only: zones scale from Z1 to Z7, percentages from 0 to 120 %, rpe from 0 to 10. */
  height: number;
  zone?: number;
  label?: string;
  /** The step the bar belongs to, as indexes from `workout.steps` down (see `StepPath` in workoutedit). */
  path: readonly number[];
  /** "rest" for a rest step, the rest after a strength set and an EMOM minute given to a rest; everything else is "work". */
  role: "work" | "rest";
}>;

export const MAX_PREVIEW_BARS = 5000;
const ZONE_HEIGHTS = [0.25, 0.35, 0.5, 0.65, 0.8, 0.9, 1] as const;
const REST_HEIGHT = 0.1;
const NEUTRAL_HEIGHT = 0.5;
const STRENGTH_HEIGHT = 0.7;
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

function targetHeight(step: IntervalStep): number {
  const t = step.target;
  if (t === undefined) return NEUTRAL_HEIGHT;
  if ("zone" in t) return ZONE_HEIGHTS[t.zone - 1] ?? NEUTRAL_HEIGHT;
  if ("percent" in t) return clamp01((step.ramp !== undefined && step.ramp.from > t.percent ? step.ramp.from : t.percent) / 120);
  return clamp01(t.rpe / 10);
}

function stepLabel(step: Step): string | undefined {
  if (step.kind === "strength") return step.exercise;
  if (step.kind === "interval") return step.label;
  return undefined;
}

/**
 * The bars of a workout in time order: endurance by time, strength and circuits as one bar per set with the rest after it,
 * EMOM as one bar per minute, AMRAP as one bar. Pieces whose time is unknown (see `workoutDuration`) have no bar.
 * Every bar carries the path of its step (an EMOM minute the path of the step done in it), so a tap maps back to the script.
 * At most `MAX_PREVIEW_BARS` bars are produced.
 */
export function previewBars(workout: Workout, options: ScriptTimeOptions = {}): PreviewBar[] {
  const bars: PreviewBar[] = [];
  let cursor = 0;
  const full = (): boolean => bars.length >= MAX_PREVIEW_BARS;
  const push = (path: readonly number[], role: "work" | "rest", durationSeconds: number, height: number, zone: number | undefined, label: string | undefined): void => {
    if (full() || durationSeconds <= 0) return;
    bars.push({
      startSeconds: cursor,
      durationSeconds,
      height,
      ...(zone !== undefined ? { zone } : {}),
      ...(label !== undefined ? { label } : {}),
      path,
      role,
    });
    cursor += durationSeconds;
  };
  const walk = (steps: readonly Step[], parent: readonly number[]): void => {
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index] as Step;
      const path = [...parent, index];
      if (full()) return;
      switch (step.kind) {
        case "interval": {
          const s = intervalSeconds(step, options);
          if (s !== null) push(path, "work", s, targetHeight(step), step.target !== undefined && "zone" in step.target ? step.target.zone : undefined, step.label);
          break;
        }
        case "rest":
          push(path, "rest", step.seconds, REST_HEIGHT, undefined, undefined);
          break;
        case "strength": {
          const work = setWorkSeconds(step, options);
          const rest = step.restSeconds ?? options.defaultRestSeconds;
          const height = step.load !== undefined && "percentOf1RM" in step.load ? clamp01(step.load.percentOf1RM / 100) : STRENGTH_HEIGHT;
          for (let i = 0; i < step.sets && !full(); i++) {
            if (work !== null) push(path, "work", work, height, undefined, step.exercise);
            if (rest !== undefined) push(path, "rest", rest, REST_HEIGHT, undefined, undefined);
          }
          break;
        }
        case "repeat":
          for (let i = 0; i < step.times && !full(); i++) walk(step.steps, path);
          break;
        case "circuit":
          for (let i = 0; i < step.rounds && !full(); i++) walk(step.steps, path);
          break;
        case "emom":
          for (let minute = 0; minute < step.minutes && !full(); minute++) {
            const inner = minute % step.steps.length;
            const current = step.steps[inner];
            const isRest = current === undefined || current.kind === "rest";
            push([...path, inner], isRest ? "rest" : "work", 60, isRest ? REST_HEIGHT : STRENGTH_HEIGHT, undefined, current === undefined ? undefined : stepLabel(current));
          }
          break;
        case "amrap":
          push(path, "work", step.minutes * 60, STRENGTH_HEIGHT, undefined, "AMRAP");
          break;
      }
    }
  };
  walk(workout.steps, []);
  return bars;
}
