task: SNW-238 Preparazione gara (StraMilano Sotto Zero, 29/11/2026, 10 km): obiettivo gara, previsione Riegel con intervallo, passo/split, conto alla rovescia, quanto manca dal piano
owner: sessione Claude «sinew-b5» — sub-agente Sonnet in worktree, integrato dall'orchestratore
branch: ai/beta/race-prep (SOLO LOCALE, non pushato)
paths: apps/web/src/features/race (nuovo), packages/domain/src/racegoal.ts (nuovo), packages/data/src/race-records.ts (nuovo, collezione race_goals), tools/e2e/tests/race.spec.ts; tocchi minimi: features/training/TrainingTabs.tsx + messages.ts (voce «Gara»), routes.tsx (una riga)
status: in-progress
progress: 55%
updated: 2026-11-04
notes: nuova collezione sincronizzata race_goals (ponte in @sinew/data + factory nel dominio, con test). Previsione = riegelPrediction di @sinew/science (nessuna formula nuova).
