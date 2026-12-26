# TESTING — regole dei test

## I test non leggono l'ora reale

Un test deve dare lo stesso risultato **a qualsiasi giorno e ora**: lunedì o domenica, primo del mese, 31 dicembre, 29 febbraio, notte a ridosso della mezzanotte UTC, cambio d'ora legale. Nel 2026-12 la CI è diventata rossa due volte per questo (un test con `Date.now()` a ridosso della mezzanotte UTC; fixture con corse a −2/−5 giorni che nel weekend cadevano tutte nella settimana corrente).

### E2E (`tools/e2e`)
- Tutte le date vengono da `tests/support/clock.ts`: `today()`, `dayAt(n)`, `weekdayIndex()`, `nowMs()`. Mai `Date.now()` né `new Date()` senza argomenti: lo vieta ESLint (`no-restricted-syntax` su `tools/e2e/**`), fuori da `clock.ts`. Per le durate si usa `performance.now()`.
- Le fixture si ancorano alla **settimana** (`weekDay(i)`, lunedì = 0) o al mese, non a «oggi − N giorni» quando conta in quale settimana/mese cadono.
- `E2E_TODAY=YYYY-MM-DD` esegue l'intera suite come se oggi fosse quel giorno (mezzogiorno locale; il clock del browser viene spostato da `support/test.ts`). Date da provare dopo ogni modifica a fixture/orari: un lunedì (2026-12-21), sabato (2026-12-26), domenica (2026-12-27), 31 dicembre (2026-12-31), 1 gennaio (2027-01-01), 29 febbraio (2028-02-29).
  `cd tools/e2e && E2E_TODAY=2026-12-27 E2E_PORT=5901 pnpm exec playwright test --project=phone --trace off --workers=3`
- Dentro `page.evaluate` il browser ha già il clock spostato: si passa `nowMs()` come argomento invece di leggere `Date` nel nodo.

### Vitest (apps/web, packages/*)
- Un test che dipende dal tempo usa `vi.useFakeTimers()` / `vi.setSystemTime(...)` con una data scelta (e la ripristina con `vi.useRealTimers()`), oppure passa la data come parametro. Mai attese su «oggi» reale.
- Ricorda che `packages/domain` è puro: la data si inietta.
- Controllo periodico: eseguire i pacchetti con `TZ=Pacific/Auckland`, `TZ=America/Los_Angeles`, `TZ=Europe/Rome` e con l'orologio spostato (es. weekend, 1 gennaio, 2028-02-29, 2027-03-28 e 2026-10-25 per l'ora legale in Europe/Rome).

### Limiti noti
- `E2E_TODAY` non può essere anteriore al 2026-12-25: il dominio ha una data di taglio reale (`LAST_DAY_WITH_FIBRE` in `packages/domain/src/carbreread.ts`) e `net-carbs.spec.ts` la attraversa; una data prima del taglio non è un «oggi» possibile.
- Con la macchina molto carica (load ≫ numero di core, es. più agenti insieme) i test e2e e alcuni vitest (`keys.test.tsx` USDA) possono fallire per tempo; si rilancia a macchina scarica prima di indagare sulle date.
- Un test sull'ora legale o sul cambio di fuso non cambia `TZ` a metà: usa `vi.setSystemTime` con l'istante esplicito (`new Date("2026-11-02T00:30:00+13:00")`) e, se serve, `process.env.TZ` ripristinata nel `finally`.
