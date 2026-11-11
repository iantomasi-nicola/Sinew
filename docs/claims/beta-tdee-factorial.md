task: TDEE fattoriale con tabella MET del Compendium (SCI-EN-04/05/06, backlog SNW-312)
owner: sub-agente Claude (sessione cloud 10-11/11)
branch: ai/beta/tdee-factorial (SOLO LOCALE, non pushato)
paths: packages/science/src/exercise*, packages/science/src/result.ts, packages/science/src/index.ts, apps/web/src/features/progress (energy, factorial, methods, messages, Energy.tsx, data.ts), tools/e2e/tests/energy-factorial.spec.ts, tools/e2e/tests/checkin-progress.spec.ts (1 riga), docs/SCIENTIFIC_METHODS.md, docs/LEGACY_MAP.csv (SNW-960..964)
status: done
progress: 100%
updated: 2026-11-11
notes: SCI-EN-07 (corsa dal costo per metro, di Prampero 1986, A) + ramo kcal orologio (SCI-EN-04) + esclusione passi 180/100 al minuto (SCI-EN-05) + TDEE fattoriale medio di 7 giorni in Energia, interruttori FACTORIAL_SWITCHES (v1 dall'11/11/2026). Tabella MET per codice NON letta (pacompendium.com non raggiungibile): forza/calisthenics -> kcal orologio o "senza stima" (SNW-960). Target invariato (SNW-963). Gate verdi: lint, typecheck, test science 63 e web 1089, build+budget 104,8 KB, e2e 5340/5341.
