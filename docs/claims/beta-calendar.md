task: SNW-970 Calendario unificato (/calendar): mese a griglia + settimana, pasti pianificati/mangiati, allenamento pianificato/fatto, gare, check-in saltato; foglio giorno ?day=
owner: sessione Claude «sinew-b5» — sub-agente Sonnet in worktree, integrato dall'orchestratore
branch: ai/beta/calendar (SOLO LOCALE, non pushato)
paths: apps/web/src/features/calendar (nuovo), apps/web/src/routes.tsx (una riga), apps/web/src/shell/destinations.ts + i18n/messages.ts (voce «Calendario»), tools/e2e/tests/calendar.spec.ts, docs/LEGACY_MAP.csv (SNW-970..979)
status: in-progress
progress: 5%
updated: 2026-11-11
notes: nessun dato duplicato, nessuna scrittura: solo proiezioni pure sui record di plan_items, meal_log, planned_workouts, activities, workout_sessions, race_goals, checkin_skips. Porta e2e 5350-5359.
