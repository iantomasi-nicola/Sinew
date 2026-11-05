task: Mangiato fuori piano (SNW-581/137/208), quantità effettiva (SNW-582) e limiti unificati Piano/Energia (SNW-580, SNW-369)
owner: sub-agente Sonnet «beta-offplan-limits» (worktree agent-a928915cb2be34a34)
branch: ai/beta/offplan-limits (SOLO LOCALE, non pushato)
paths: packages/domain/src/{checkin,mealplan,habits,autoplan}.ts(+test), packages/data/src/{training-records,export-tables,nutrition-targets-records}.ts(+test), apps/web/src/features/{mealplan,today,progress}, tools/e2e/tests
status: review
progress: 100%
updated: 2026-11-04
notes: non tocca features/checkin, shopping, pantry. Dominio: MealLogEntry diventa FoodLogEntry | FreeLogEntry (kcal libere, sconosciuto = null, mai 0).

done: kcal libere nel registro (dominio checkin.ts + ponte training-records + export), «Ho mangiato altro» (foglio nel Piano, entrata da Oggi), «Altra dose» (markEaten con quantità effettiva), ponte nutrition_targets in packages/data (SNW-369) come unica fonte del limite kcal (SNW-580): Energia suggerisce e scrive nello stesso record, Progress e Piano lo leggono; vecchio features/mealplan/targets.ts eliminato. Backlog SNW-640..646.
