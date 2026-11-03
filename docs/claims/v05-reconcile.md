task: V0.5 — riconciliare Meal Plan, intervals.icu, importazione, Scan/Foto e Chiavi AI con il design di packages/ui (pattern) e sistemare i 20 e2e rossi
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: apps/web/src/features/{mealplan,icu,import,ai}, apps/web/src/features/foods/capture, tools/e2e/tests/{mealplan,icu,import,capture}.spec.ts
status: review
progress: 100%
updated: 2026-10-28
notes: segue docs/UI_PLAYBOOK.md e i pattern di packages/ui (docs/DESIGN_SYSTEM.md «Pattern»). Può aggiungere UNA voce di navigazione in shell/destinations.ts e le chiavi nav.* corrispondenti (nient'altro in shell).

risultato: icu, meal plan, import e capture e2e gia' verdi al tip 6c8467d; portati ai pattern Scan, Foto, Revisione, Chiavi AI; ritocchi a Piano pasti (fogli, limiti nell'intestazione), Importazione (una sola azione piena), Connect icu. Mancanze di pattern: SNW-400..404.
