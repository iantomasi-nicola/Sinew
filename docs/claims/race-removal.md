task: Rimozione modulo gara (Preparazione gara / race_goals / Riegel / marcatori gara nel calendario) — decisione utente 24/12
owner: sub-agente race-removal (Claude Sonnet 5.5)
branch: ai/beta/race-removal (SOLO LOCALE, non pushato)
paths: apps/web/src/features/race, apps/web/src/features/calendar, apps/web/src/features/training/TrainingTabs.tsx, apps/web/src/routes.tsx, packages/data/src/race-records*, packages/domain/src/racegoal*, packages/science/src/running*, tools/e2e/tests/race.spec.ts, docs
status: in-progress
progress: 5%
updated: 2026-12-24
notes: avvio. Scelta dati: la collezione race_goals perde lo schema ma i record restano nello store/backup/sync come record opachi (collezioni senza schema sono libere).
