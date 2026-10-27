import axe from "axe-core";

/** Structural accessibility check. jsdom has no layout, so colour contrast is covered by the token tests. */
export async function violations(container: HTMLElement): Promise<string[]> {
  const result = await axe.run(container, { rules: { "color-contrast": { enabled: false } } });
  return result.violations.map((v) => `${v.id}: ${v.help}`);
}
