task: V0.5 UI — Meal Plan: vista giorno e settimana 7 giorni (desktop), quantità, kcal/macro, consumato vs pianificato, scarto da obiettivi (targetDeltas), copia/sposta/scambia giorno con undo/redo
owner: sub-agente Sonnet (sessione Claude 01EdSFFM, notte 28/10)
branch: agent/mealui-night
paths: apps/web/src/features/mealplan, tools/e2e/tests/mealplan.spec.ts e support/page-checks.ts, riga di rotta lazy in apps/web/src/routes.tsx, packages/domain/src/mealplan.ts (solo swapMeals, autorizzato dal coordinatore), docs/screenshots/mealplan
status: review
updated: 2026-10-28
progress: 100%
notes: completato, vedi sezione Meal Plan UI di AGENT_HANDOFF. Backlog SNW-368..372. Non tocco packages/ui, shell/destinations.ts, token, stili globali, i18n/messages.ts.
