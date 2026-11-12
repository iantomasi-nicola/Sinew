task: SNW-1040..1049 Calendario: azioni dal foglio del giorno (sposta/copia allenamento o pasti con anteprima e Annulla, check-in fatto + promemoria, abbinamento pianificato↔fatto per singolo allenamento SNW-882, export .ics SNW-973)
owner: sub-agente Sonnet «calendar-actions»
branch: ai/beta/calendar-actions (SOLO LOCALE, non pushato)
paths: apps/web/src/features/calendar, packages/domain/src/workoutpairing.ts (+test, +export in index.ts), tools/e2e/tests/calendar-actions.spec.ts, docs/LEGACY_MAP.csv (SNW-1040..), docs/SCIENTIFIC_METHODS.md non toccato
status: in corso
progress: 60%
updated: 2026-11-12
notes: nessuna logica parallela: si riusano copyDay/moveMealDay (mealplan), copyDay/moveDay (training), commit/changesBetween delle due schermate. Non si tocca Spesa/Dispensa.
