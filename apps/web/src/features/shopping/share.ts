/*
  The shopping list as plain text, to paste into a message or share with whoever does the shopping. Pure: the screen
  gives it the lines already written in the person's language, grouped by aisle in the order of the supermarket.
*/

export interface TextGroup {
  readonly heading: string;
  readonly lines: readonly string[];
}

/** A title, then each group as a heading and one «- line» per item. Empty groups are left out. */
export function listAsText(title: string, groups: readonly TextGroup[]): string {
  const blocks = groups.filter((g) => g.lines.length > 0).map((g) => [g.heading, ...g.lines.map((line) => `- ${line}`)].join("\n"));
  return [title, ...blocks].join("\n\n");
}

export type ShareResult = "shared" | "copied" | "cancelled" | "failed";

/** The system share sheet where there is one (a phone), else the clipboard. Closing the sheet is not an error. */
export async function shareText(title: string, text: string): Promise<ShareResult> {
  try {
    if (typeof navigator.share === "function") {
      await navigator.share({ title, text });
      return "shared";
    }
    await navigator.clipboard.writeText(text);
    return "copied";
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "failed";
  }
}
