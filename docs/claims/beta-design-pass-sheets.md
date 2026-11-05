task: Passata di design dei fogli (foglio allenamento pianificato e simili): Sheet con intestazione e azioni sticky, striscia-giorni, DateField/TimeField, gerarchia azioni, Facts, badge origine; pattern in packages/ui
owner: sub-agente «design-pass-sheets» (Sonnet) per la principale
branch: ai/beta/design-pass-sheets
paths: packages/ui, apps/web/src/components/Sheet*, apps/web/src/features/training (solo DaySheet/WorkoutSheet/CloseLink/css fogli), apps/web/src/features/style (pagina /style), docs/DESIGN_SYSTEM.md, docs/LEGACY_MAP.csv (SNW-700+), tools/e2e/tests/training.spec.ts
status: in-progress
progress: 85% — pattern ui, fogli training, e2e training, /style, docs e backlog fatti; restano gate finali (typecheck -r, test web/ui, budget, e2e completo)
updated: 2026-11-05
notes: non toccare mealplan, shopping, pantry, checkin, progress, today, energy, foods né etichette di menu/schede in features/training/messages.ts
