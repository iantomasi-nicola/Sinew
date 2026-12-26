import { expect, test, type Locator, type Page } from "./test";
import { noSidewaysScroll, shot } from "./page-checks";

/**
 * A flow walked like a person does and COUNTED: every tap, every field typed and every key pressed on purpose is one action.
 * Scrolling is not an action; what the app does by itself (the scanner that reads, a field that already has the focus) is not either.
 * `max` is the declared budget of the flow: a step added by mistake fails the test, like any other regression.
 */
export class Walk {
  private readonly steps: string[] = [];
  constructor(
    private readonly page: Page,
    private readonly flow: string,
    private readonly max: number,
  ) {}

  async tap(target: Locator, what: string): Promise<void> {
    await target.click();
    await this.did(`tocco: ${what}`);
  }

  async type(target: Locator, text: string, what: string): Promise<void> {
    await target.fill(text);
    await this.did(`scrivo: ${what}`);
  }

  /** A key pressed on purpose (Enter to save, a shortcut). Without a target it goes to whatever has the focus. */
  async press(key: string, what: string, target?: Locator): Promise<void> {
    if (target === undefined) await this.page.keyboard.press(key);
    else await target.press(key);
    await this.did(`tasto: ${what}`);
  }

  get count(): number {
    return this.steps.length;
  }

  private async did(step: string): Promise<void> {
    this.steps.push(step);
    await shot(this.page, `flow-${this.flow.split(" ")[0] ?? ""}-${String(this.steps.length)}`);
  }

  async done(): Promise<void> {
    await shot(this.page, `flow-${this.flow.split(" ")[0] ?? ""}-end`);
    test.info().annotations.push({ type: "actions", description: `${this.flow}: ${String(this.steps.length)} (max ${String(this.max)}) — ${this.steps.join(" · ")}` });
    if (process.env["E2E_FLOWS"] === "1") console.log(`${this.flow}: ${String(this.steps.length)} — ${this.steps.join(" · ")}`);
    expect(this.steps.length, `«${this.flow}» took ${this.steps.join(", ")}`).toBeLessThanOrEqual(this.max);
    expect(await noSidewaysScroll(this.page), `«${this.flow}» scrolls sideways`).toBe(true);
  }
}
