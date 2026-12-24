task: V1.1 «Nutrition Intelligence»: prezzi osservati e Open Prices, spese con budget, micronutrienti, fueling, integratori (evidenza), promemoria locali, ottimizzatore dei pasti, verifica ricetta da link
owner: sub-agente V1.1 nutrizione
branch: ai/v1x/nutrition-intelligence (SOLO LOCALE, non pushato)
paths: apps/web/src/features/nutrition/**, packages/domain/src/{budget,micros,reminders,optimizer}.ts, packages/science/src/{fueling,micronutrients,supplements}.ts, packages/data/src/{spending-settings,food-micros,open-prices}*.ts, tools/e2e/tests/nutrition-*.spec.ts, docs/SCIENTIFIC_METHODS.md (SCI-NU-04 in poi), righe SNW-2510..2517 in docs/LEGACY_MAP.csv
status: in-progress
progress: 90%
updated: 2026-12-24
notes: porta E2E 5220-5229; tutto il codice nuovo in chunk lazy sotto un'unica rotta /meals/*. Fatto: tutte le fette, test di unità, e2e nutrition-insights. Restano: suite completa e chiusura.
