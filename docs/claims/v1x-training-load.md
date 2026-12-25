task: Carico interno dell'allenamento (sRPE, SCI-TR-07): sforzo della seduta, carico della settimana, confronto con le 4 settimane prima (SNW-5600; nell'handoff era «SNW-3501 carico sRPE», ID che nel CSV è la HRV importata)
owner: sub-agente ai/v1x/training-load
branch: ai/v1x/training-load (SOLO LOCALE, non pushato)
paths: packages/science/src/training-load.ts, packages/domain/src/sessioneffort.ts, packages/data/src/effort-records.ts, apps/web/src/features/training (Log, LogDetail, load, Effort), docs/SCIENTIFIC_METHODS.md (SCI-TR-07), tools/e2e/tests/training-load.spec.ts
status: in-progress
progress: 10%
updated: 2026-12-25
notes: raccolta nuova session_efforts (la sync di intervals.icu riscrive le attività: lo sforzo non può stare lì). Niente ACWR, soglie o avvisi. E2E_PORT 5600-5609
