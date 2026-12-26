/*
  The virtual keyboard, in one place for every screen. A phone keyboard takes half the screen and the browsers disagree on what
  that means (Chrome Android with `interactive-widget=resizes-content` shrinks the layout; Safari on iOS and iPadOS keeps the layout and
  shrinks only the visual viewport, then pans it). This module reads `window.visualViewport` and gives the CSS what it needs:
    --visual-viewport-height / --visual-viewport-top   what is left above the keyboard (the sheets size themselves to it);
    <html data-keyboard="open">                        a text field has the focus and the visible height dropped by more than 20%.
  While it is open the field in use is kept in view, with room for a few results under it (the `scroll-margin` of base.css).
*/

/** The keyboard counts as open when the visible height is below this share of the height without it. */
const OPEN_BELOW = 0.8;

const NOT_TEXT = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

/** A field that raises the on-screen keyboard. */
export function isTextField(element: Element | null): element is HTMLElement {
  if (element instanceof HTMLTextAreaElement) return !element.readOnly;
  if (element instanceof HTMLInputElement) return !element.readOnly && !NOT_TEXT.has(element.type);
  return element instanceof HTMLElement && element.isContentEditable === true;
}

/** Starts the watch; the returned function stops it. Without a visual viewport (an old browser) nothing happens: the browser's own behaviour stays. */
export function startKeyboardWatch(): () => void {
  const viewport = window.visualViewport;
  if (viewport === null || viewport === undefined) return () => undefined;
  const root = document.documentElement;
  let baseline = Math.max(viewport.height, window.innerHeight);
  let width = window.innerWidth;
  let frame = 0;
  let wasOpen = false;

  const reveal = (): void => {
    const active = document.activeElement;
    if (isTextField(active)) active.scrollIntoView({ block: "nearest", inline: "nearest" });
  };

  const update = (): void => {
    frame = 0;
    // A turned screen has another height: the old reference is wrong.
    if (window.innerWidth !== width) {
      width = window.innerWidth;
      baseline = viewport.height;
    }
    root.style.setProperty("--visual-viewport-height", `${String(Math.round(viewport.height))}px`);
    root.style.setProperty("--visual-viewport-top", `${String(Math.round(viewport.offsetTop))}px`);
    const typing = isTextField(document.activeElement);
    if (!typing) baseline = Math.max(baseline, viewport.height);
    const open = typing && viewport.height < baseline * OPEN_BELOW;
    if (open) root.setAttribute("data-keyboard", "open");
    else root.removeAttribute("data-keyboard");
    if (open) reveal();
    wasOpen = open;
  };
  const schedule = (): void => {
    if (frame === 0) frame = requestAnimationFrame(update);
  };
  // The focus has already moved when `focusout` fires, so a field handing over to another one never flickers the flag.
  const later = (): void => void setTimeout(schedule, 0);

  viewport.addEventListener("resize", schedule);
  viewport.addEventListener("scroll", schedule);
  document.addEventListener("focusin", schedule);
  document.addEventListener("focusout", later);
  update();
  return () => {
    viewport.removeEventListener("resize", schedule);
    viewport.removeEventListener("scroll", schedule);
    document.removeEventListener("focusin", schedule);
    document.removeEventListener("focusout", later);
    if (frame !== 0) cancelAnimationFrame(frame);
    if (wasOpen) root.removeAttribute("data-keyboard");
  };
}
