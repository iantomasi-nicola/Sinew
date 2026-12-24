/*
  The security policy of the app forbids building code from text. Zod tries it once to know whether it may, and the browser
  reports every attempt as a violation, so it is told not to. The setting is written where Zod reads it (its shared
  configuration object, which it creates only when missing): importing Zod here to call `z.config` would put the library in the first
  download. `zod-policy.test.ts` fails if a new version of Zod stops reading it. The boot script in index.html imports
  it before anything else.
*/
(globalThis as { __zod_globalConfig?: { jitless?: boolean } }).__zod_globalConfig = { jitless: true };
export {};
