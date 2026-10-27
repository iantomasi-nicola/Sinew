import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import boundaries from 'eslint-plugin-boundaries';

const root = dirname(fileURLToPath(import.meta.url));
const sourceFiles = ['packages/*/src/**/*.{ts,tsx}', 'apps/*/src/**/*.{ts,tsx}'];
const layers = {
  domain: ['domain'],
  data: ['domain', 'data'],
  integrations: ['domain', 'data', 'integrations'],
  ui: ['ui'],
  migration: ['domain', 'data', 'migration'],
  web: ['domain', 'data', 'integrations', 'ui', 'migration', 'web'],
};

export default [
  { ignores: ['**/node_modules/**', '**/dist/**', '**/coverage/**'] },
  { ...js.configs.recommended, files: ['**/*.{ts,tsx}'] },
  ...tseslint.configs.recommended.map((config) => ({
    ...config, files: ['**/*.{ts,tsx}'],
  })),
  {
    files: sourceFiles,
    plugins: { boundaries },
    settings: {
      'boundaries/root-path': root,
      'boundaries/dependency-nodes': ['import', 'export', 'require', 'dynamic-import'],
      'boundaries/files': [{ category: 'test', pattern: '**/*.test.{ts,tsx}' }],
      'boundaries/elements': [
        ...Object.keys(layers).map((type) => ({
          type,
          pattern: type === 'web' ? 'apps/web/src'
            : `packages/${type === 'migration' ? 'migrate-v0' : type}/src`,
        })),
        { type: 'spike', pattern: 'spikes/*' },
        { type: 'tooling', pattern: 'tooling' },
      ],
      'import/resolver': {
        typescript: { project: 'tsconfig.json' },
      },
    },
    rules: {
      'boundaries/no-unknown-files': 'error',
      'boundaries/no-unknown-dependencies': 'error',
      'boundaries/dependencies': ['error', {
        default: 'disallow',
        checkAllOrigins: true,
        checkUnknownLocals: true,
        checkInternals: true,
        policies: [
          ...Object.entries(layers).map(([from, allowed]) => ({
            from: { element: { type: from } },
            allow: { to: { element: { types: { anyOf: allowed } } } },
          })),
          {
            from: { element: { type: '!domain' } },
            allow: { to: { module: { origin: 'external', source: '!@sinew/**' } } },
          },
          { disallow: { to: { file: { categories: 'test' } } } },
        ],
      }],
    },
  },
  {
    files: ['packages/domain/src/**/*.ts'],
    rules: {
      'no-restricted-globals': ['error',
        'fetch', 'XMLHttpRequest', 'WebSocket', 'localStorage', 'sessionStorage',
        'indexedDB', 'window', 'document', 'navigator', 'process', 'console',
      ],
      'no-restricted-properties': ['error',
        { object: 'Date', property: 'now', message: 'Pass time explicitly to the domain.' },
        { object: 'Math', property: 'random', message: 'Pass randomness explicitly to the domain.' },
      ],
      'no-restricted-syntax': ['error',
        { selector: 'ImportExpression', message: 'Domain imports must be static and local.' },
        { selector: 'TSImportType', message: 'Use a static type import so boundaries can be checked.' },
      ],
    },
  },
];
