/** Anything JSON can carry. `null` is a value ("unknown"), distinct from `0` and from a missing key. */
export type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/**
 * Deterministic text form: object keys sorted, no whitespace. Two producers
 * that agree on the data agree on the text, whatever their key order, which
 * is what makes the backup checksum stable.
 */
export function canonicalJson(value: Json): string {
  // Iterative, with an explicit stack of text pieces and values still to write: no input can exhaust the call stack.
  type Step = { readonly text: string } | { readonly value: Json };
  const out: string[] = [];
  const pending: Step[] = [{ value }];
  for (let step = pending.pop(); step !== undefined; step = pending.pop()) {
    if ("text" in step) {
      out.push(step.text);
      continue;
    }
    const item = step.value;
    if (item === null || typeof item !== "object") {
      out.push(JSON.stringify(item));
      continue;
    }
    const steps: Step[] = [];
    if (Array.isArray(item)) {
      steps.push({ text: "[" });
      (item as readonly Json[]).forEach((member, index) => {
        if (index > 0) steps.push({ text: "," });
        steps.push({ value: member });
      });
      steps.push({ text: "]" });
    } else {
      const object = item as { readonly [key: string]: Json };
      steps.push({ text: "{" });
      Object.keys(object)
        .sort()
        .forEach((key, index) => steps.push({ text: `${index > 0 ? "," : ""}${JSON.stringify(key)}:` }, { value: object[key] as Json }));
      steps.push({ text: "}" });
    }
    // The stack writes the last step pushed first: push in reverse.
    for (let i = steps.length - 1; i >= 0; i--) pending.push(steps[i] as Step);
  }
  return out.join("");
}

/**
 * Best-effort JSON copy of something that failed validation, so the original
 * payload can be shown and recovered later. Values JSON cannot carry
 * (`undefined`, cycles, bigint) degrade to their text form instead of throwing.
 * A value too deep for `JSON.stringify` (and for the stores' structured clone) is kept as its canonical JSON
 * text: a flat string any store can hold and any screen can show.
 */
export function toJson(value: unknown): Json {
  try {
    const text = JSON.stringify(value);
    return text === undefined ? null : (JSON.parse(text) as Json);
  } catch {
    try {
      return canonicalJson(value as Json);
    } catch {
      return String(value);
    }
  }
}
