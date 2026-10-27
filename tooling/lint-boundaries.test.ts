import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../', import.meta.url));
const eslint = new ESLint({ cwd: root });

async function rulesFor(code: string, file = 'packages/domain/src/probe.ts'): Promise<string[]> {
  const results = await eslint.lintText(code, { filePath: `${root}${file}` });
  expect(results).toHaveLength(1);
  return results.flatMap((result) => result.messages.map((message) => message.ruleId ?? 'parse-error'));
}

describe('executable architecture boundaries', () => {
  it.each([
    "import 'node:fs';",
    "import 'fs';",
    "import 'react';",
    "import type { CSSProperties } from 'react'; export type Style = CSSProperties;",
    "export * from '../../../spikes/sync/network.js';",
    "import '../../../spikes/sync/cursor.test.js';",
  ])('rejects domain dependency: %s', async (code) => {
    const rules = await rulesFor(code);
    expect(rules.some((rule) => rule.startsWith('boundaries/'))).toBe(true);
    expect(rules).not.toContain('parse-error');
  });

  it('allows internal static imports and a pure calculation', async () => {
    expect(await rulesFor("import './index.js'; export const double = (value: number): number => value * 2;"))
      .toEqual([]);
  });

  it.each([
    "fetch('/api');",
    "localStorage.getItem('record');",
    "indexedDB.open('data');",
    'process.exit(0);',
  ])('rejects hidden I/O in the domain: %s', async (code) => {
    expect(await rulesFor(code)).toContain('no-restricted-globals');
  });

  it.each(['Date.now();', 'Math.random();'])('requires explicit nondeterministic input: %s', async (code) => {
    expect(await rulesFor(code)).toContain('no-restricted-properties');
  });

  it('rejects a dynamic dependency that cannot be statically classified', async () => {
    expect(await rulesFor('export const load = (path: string) => import(path);'))
      .toContain('no-restricted-syntax');
  });

  it('rejects production files outside the declared architecture', async () => {
    expect(await rulesFor('export const value = 1;', 'packages/unknown/src/probe.ts'))
      .toContain('boundaries/no-unknown-files');
  });

  it.each([
    "import '../../domain/src/index.js';",
    "import '@sinew/domain';",
    "export * from '@sinew/domain';",
  ])('keeps UI independent of the domain: %s', async (code) => {
    expect(await rulesFor(code, 'packages/ui/src/probe.ts'))
      .toContain('boundaries/dependencies');
  });

  it.each([
    "import '../../domain/src/index.js';",
    "import '@sinew/domain';",
  ])('allows the data layer to consume the domain: %s', async (code) => {
    expect(await rulesFor(code, 'packages/data/src/probe.ts')).toEqual([]);
  });

  it('does not mistake an unresolved workspace alias for an allowed external library', async () => {
    expect(await rulesFor("import '@sinew/unknown';", 'packages/ui/src/probe.ts'))
      .toContain('boundaries/dependencies');
  });
});
