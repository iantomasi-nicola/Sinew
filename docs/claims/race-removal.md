task: Rimozione modulo gara (Preparazione gara / race_goals / Riegel / marcatori gara nel calendario) — decisione utente 24/12
owner: sub-agente race-removal (Claude Sonnet 5.5)
branch: ai/beta/race-removal (SOLO LOCALE, non pushato)
paths: apps/web/src/features/race, apps/web/src/features/calendar, apps/web/src/features/training/TrainingTabs.tsx, apps/web/src/routes.tsx, packages/data/src/race-records*, packages/domain/src/racegoal*, packages/science/src/running*, tools/e2e/tests/race.spec.ts, docs
status: done
progress: 100%
updated: 2026-12-24
notes: fatto e mergeato col ramo di integrazione (incl. body-nav e science-review). Gate: lint, typecheck, test pacchetti, build+budget (109,8 KB: il modulo era lazy, nessun KB liberato nel bundle iniziale), e2e calendar+smoke+body-nav+consistency verdi. race_goals: record opachi conservati.
