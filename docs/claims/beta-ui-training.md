task: Beta — interfaccia allenamenti: planner (sposta/cambia con undo), editor di script con anteprima grafica per sport, registro allenamenti, massimali/zone/goal (dominio già pronto)
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: apps/web/src/features/training (nuovo), tools/e2e/tests/training.spec.ts
status: review
progress: 100%
updated: 2026-11-03
notes: segue docs/UI_PLAYBOOK.md e i pattern di packages/ui (docs/DESIGN_SYSTEM.md «Pattern»). Può aggiungere UNA voce di navigazione in shell/destinations.ts e le chiavi nav.* corrispondenti (nient'altro in shell).

Consegna (03/11): rotte /training (settimana, sposta/copia/elimina/scambia con annulla-ripeti, trascinamento su desktop), /training/new e /training/:id (editor: anteprima a barre, «cosa dice questo script», errori con riga/colonna, operazioni strutturate, bozza, riferimenti), /training/log (+ dettaglio sessione/attività, registrazione a mano), /training/records (massimali, velocità critica da packages/science, obiettivi). Test: 85 unit/schermata in features/training, e2e training.spec.ts (28 a 3 viewport), suite completa 3 volte verde (218 passati). JS iniziale 103,4 KB. Backlog SNW-440..449.
