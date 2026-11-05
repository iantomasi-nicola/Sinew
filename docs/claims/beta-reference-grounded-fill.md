task: Compila con AI "da fonte di riferimento" (USDA FoodData Central): recupera, non inventare
owner: sub-agente Sonnet (coordinatore sinew-b5)
branch: ai/beta/reference-grounded-fill (SOLO LOCALE, non pushato)
paths: apps/web/src/features/foods/reference, apps/web/src/features/foods/aifill, apps/web/src/features/ai (campo chiave FDC), packages/domain/src/food.ts, packages/data/src/domain-records.ts, tools/e2e/tests/reference-fill.spec.ts
status: in-progress
progress: 5%
updated: 2026-11-05
notes: E2E_PORT 4710. Nuova provenienza "reference" in FoodSource + Food.reference (opzionale, migration-safe).
