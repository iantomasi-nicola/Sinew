task: R9/R11 Ponti dei record per i nuovi tipi del dominio: weigh_ins, meal_log, goals, planned_workouts, workout_sessions
owner: sessione Claude «01EdSFFM» (secondaria), con sub-agenti in worktree locali (integrati e riletti da me prima del push)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/data/src/training-records.ts, packages/data/src/training-records.test.ts
status: review
updated: 2026-10-27
notes: solo funzioni pure o ponti validati, nessuna formula fisiologica; in index.ts si appendono solo gli export.

Note 2026-10-27 (richieste del principale 1–3 fatte): `LocalStore.restamp`, export `hlcWall`/`formatHlc`/`canonicalJson`, validazione allineata a `push_records`. Aperto per il principale: la regola SQL sul nome collezione controlla solo 1–64 caratteri, il client impone `^[a-z][a-z0-9_]{0,63}$`; `packages/sync/test/supabase.test.ts` fallisce con "Cannot find module 'tslib'" (dipendenza di supabase-js non risolta, non legata a queste modifiche).
Note: aggiunto ponte workout_sessions (WorkoutSessionDataSchema + createWorkoutSession nel dominio) e registrato in TRAINING_COLLECTION_SCHEMAS.
