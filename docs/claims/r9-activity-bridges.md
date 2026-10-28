task: R9/R14 data bridges for activities and daily steps (requested by the intervals.icu report)
owner: sessione Claude «01EdSFFM» (secondaria)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/data/src/activity-records.ts, packages/data/src/activity-records.test.ts, packages/domain/src/intervalsicu.ts (createDailySteps)
status: review
updated: 2026-10-28
notes: nuove collezioni `activities` e `daily_steps` (aggiunte a `ALL_DOMAIN_COLLECTION_SCHEMAS`, ora 12) e factory `createDailySteps` (0 passi = «non registrato», rifiutato). API additive, da approvare dalla principale (contratto dei record). Non cambia nulla di esistente.
