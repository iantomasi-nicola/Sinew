task: Tabella MET per codice dal Compendium 2024 (forza, calisthenics, bici, nuoto, cammino, escursione, canottaggio) nel fabbisogno fattoriale (SNW-960, SNW-1090..1095)
owner: sub-agente Claude (sessione cloud 12/11)
branch: ai/beta/met-table (SOLO LOCALE, non pushato)
paths: packages/science/src/compendium*, packages/science/src/exercise*, packages/science/src/result.ts, packages/science/src/index.ts, packages/science/package.json, apps/web/src/features/progress (factorial, Energy.tsx, messages, methods), tools/e2e/tests/energy-factorial.spec.ts, docs/SCIENTIFIC_METHODS.md, docs/LEGACY_MAP.csv (SNW-1090..1095)
status: done
progress: 100%
updated: 2026-11-12
notes: 35 codici Compendium 2024 letti su pacompendium.com e verificati in automatico su pagine web, PDF 2024 e guida delle versioni (35/35 concordi); tabella Zod (versione 1, attiva dal 12/11/2026, interruttore FACTORIAL_SWITCHES.compendium) in packages/science/src/compendium-2024.ts, scelta del codice per sport e velocità; ordine per sessione: corsa SCI-EN-07 > kcal orologio > Compendium > senza stima. La scheda Energia mostra codici, MET, intervallo di sforzo, nota «media di popolazione, recupero escluso». Gate: lint, typecheck, test science 78 e web 1159, build+budget 105,4 KB, e2e energy-factorial 3/3 (porte 5470/5471). Restano SNW-1090..1095.
