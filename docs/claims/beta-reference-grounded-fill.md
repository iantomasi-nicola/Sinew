task: Compila con AI "da fonte di riferimento" (USDA FoodData Central): recupera, non inventare
owner: sub-agente Sonnet (coordinatore sinew-b5)
branch: ai/beta/reference-grounded-fill (SOLO LOCALE, non pushato)
paths: apps/web/src/features/foods/reference, apps/web/src/features/foods/aifill, apps/web/src/features/ai (campo chiave FDC), packages/domain/src/food.ts, packages/data/src/domain-records.ts, tools/e2e/tests/reference-fill.spec.ts
status: review
progress: 90%
updated: 2026-11-05
notes: E2E_PORT 4710. Fatto: FoodSource "reference" + Food.reference (opzionale, migration-safe), client USDA, abbinamento AI->record, due tasti (USDA / Gemini a due modelli con controlli), chiave FDC in Impostazioni, CSP, e2e reference-fill.spec. Backlog SNW-720..728. Manca: e2e completo finale e report.
