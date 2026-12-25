import type { StoryContent } from "./storyModel";

/*
  The story as a picture, drawn on a canvas in the browser: nothing is sent anywhere. This module is only ever loaded with the share page
  (a lazy chunk), never with the first download. Colours and the font are read from the design tokens of the open palette, so the picture
  matches the app and no colour is written here.
*/

export const STORY_WIDTH = 1080;
export const STORY_HEIGHT = 1920;

export type StoryTheme = Readonly<{ background: string; surface: string; text: string; muted: string; accent: string; font: string }>;

/** The tokens of the palette that is open. A token that is missing falls back to a neutral value so a drawing is never blank. */
export function readTheme(root: HTMLElement = document.documentElement): StoryTheme {
  const style = getComputedStyle(root);
  const token = (name: string, fallback: string): string => {
    const value = style.getPropertyValue(name).trim();
    return value === "" ? fallback : value;
  };
  return {
    background: token("--color-surface", "#111111"),
    surface: token("--color-surface-container-high", "#222222"),
    text: token("--color-on-surface", "#f2f2f2"),
    muted: token("--color-on-surface-variant", "#b0b0b0"),
    accent: token("--color-primary", "#d4a373"),
    font: token("--font-sans", "system-ui, sans-serif"),
  };
}

/** Breaks `text` into lines no wider than `maxWidth` (words are never split unless one alone is wider); at most `maxLines`, the last one ends with «…». */
export function wrapText(measure: (text: string) => number, text: string, maxWidth: number, maxLines: number): readonly string[] {
  const words = text.split(/\s+/).filter((w) => w !== "");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const next = line === "" ? word : `${line} ${word}`;
    if (measure(next) <= maxWidth || line === "") line = next;
    else {
      lines.push(line);
      line = word;
    }
  }
  if (line !== "") lines.push(line);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1] ?? "";
  while (last.length > 1 && measure(`${last}…`) > maxWidth) last = last.slice(0, -1);
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

const MARGIN = 96;

/** Draws the whole story on a 1080 × 1920 canvas. Deterministic: the same content and theme give the same picture. */
export function drawStory(ctx: CanvasRenderingContext2D, content: StoryContent, theme: StoryTheme, brand: string): void {
  const width = STORY_WIDTH;
  const inner = width - MARGIN * 2;
  const font = (size: number, weight: number): string => `${String(weight)} ${String(size)}px ${theme.font}`;
  const measure = (size: number, weight: number) => (text: string): number => {
    ctx.font = font(size, weight);
    return ctx.measureText(text).width;
  };
  ctx.clearRect(0, 0, width, STORY_HEIGHT);
  ctx.fillStyle = theme.background;
  ctx.fillRect(0, 0, width, STORY_HEIGHT);
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  let y = MARGIN + 40;
  ctx.fillStyle = theme.accent;
  ctx.font = font(44, 700);
  ctx.fillText(brand, MARGIN, y);
  y += 150;
  if (content.title !== null) {
    ctx.fillStyle = theme.text;
    for (const line of wrapText(measure(88, 700), content.title, inner, 3)) {
      ctx.font = font(88, 700);
      ctx.fillText(line, MARGIN, y);
      y += 104;
    }
  }
  if (content.date !== null) {
    ctx.fillStyle = theme.muted;
    ctx.font = font(44, 400);
    ctx.fillText(content.date, MARGIN, y + 12);
    y += 60;
  }
  y += 70;
  // Figures: two columns of cards, each with a small label, a big value and its unit.
  const gap = 32;
  const cardW = (inner - gap) / 2;
  const cardH = 220;
  content.figures.forEach((figure, i) => {
    const x = MARGIN + (i % 2) * (cardW + gap);
    const top = y + Math.floor(i / 2) * (cardH + gap);
    ctx.fillStyle = theme.surface;
    ctx.beginPath();
    ctx.roundRect(x, top, cardW, cardH, 36);
    ctx.fill();
    ctx.fillStyle = theme.muted;
    ctx.font = font(36, 500);
    ctx.fillText(figure.label, x + 40, top + 70);
    ctx.fillStyle = theme.text;
    ctx.font = font(84, 700);
    const valueWidth = measure(84, 700)(figure.value);
    ctx.fillText(figure.value, x + 40, top + 166);
    if (figure.unit !== undefined) {
      ctx.fillStyle = theme.muted;
      ctx.font = font(36, 400);
      ctx.fillText(figure.unit, x + 40 + valueWidth + 16, top + 166);
    }
  });
  y += Math.ceil(content.figures.length / 2) * (cardH + gap) + 40;
  if (content.records.length > 0) {
    ctx.fillStyle = theme.accent;
    ctx.font = font(40, 700);
    ctx.fillText(content.recordsLabel, MARGIN, y + 40);
    y += 100;
    for (const r of content.records.slice(0, 5)) {
      ctx.fillStyle = theme.text;
      ctx.font = font(48, 500);
      const value = r.value;
      const valueWidth = measure(48, 700)(value);
      const subject = wrapText(measure(48, 500), r.subject, inner - valueWidth - 40, 1)[0] ?? "";
      ctx.fillText(subject, MARGIN, y);
      ctx.font = font(48, 700);
      ctx.textAlign = "right";
      ctx.fillText(value, width - MARGIN, y);
      ctx.textAlign = "left";
      y += 80;
    }
  }
}

export type ShareOutcome = "shared" | "downloaded" | "cancelled" | "failed";

/** The picture as a PNG file, or `null` when the browser cannot encode it. */
export function canvasToFile(canvas: HTMLCanvasElement, name: string): Promise<File | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob === null ? null : new File([blob], name, { type: "image/png" })), "image/png");
  });
}

/** Whether this browser can share a picture file with the system share sheet (a phone); otherwise the picture is downloaded. */
export function canShareFile(file: File): boolean {
  return typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
}

export async function shareFile(file: File, title: string): Promise<ShareOutcome> {
  try {
    await navigator.share({ files: [file], title });
    return "shared";
  } catch (error) {
    return error instanceof DOMException && error.name === "AbortError" ? "cancelled" : "failed";
  }
}

/** The fallback everywhere: the file is saved on the device, through a link that never leaves it. */
export function downloadFile(file: File): ShareOutcome {
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return "downloaded";
}
