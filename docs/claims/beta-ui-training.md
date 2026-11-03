task: Beta — interfaccia allenamenti: planner (sposta/cambia con undo), editor di script con anteprima grafica per sport, registro allenamenti, massimali/zone/goal (dominio già pronto)
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: apps/web/src/features/training (nuovo), tools/e2e/tests/training.spec.ts
status: in-progress
progress: 40%
updated: 2026-10-28
notes: segue docs/UI_PLAYBOOK.md e i pattern di packages/ui (docs/DESIGN_SYSTEM.md «Pattern»). Può aggiungere UNA voce di navigazione in shell/destinations.ts e le chiavi nav.* corrispondenti (nient'altro in shell).

PAUSA (decisione utente 28/10: priorità alla V0.5). Stato: lavoro `wip:` NON ancora compilato né testato (nessun typecheck/lint/test eseguito).
Fatto in apps/web/src/features/training/: modello puro (training.ts, editor.ts, log.ts, records.ts), storia annulla/ripeti, azioni di scrittura, url, hook dati, draft/riferimenti in localStorage, format, settimana /training (Training, WorkoutSheet, DaySheet, CSS), editor (Editor, Steps, Issues, Explanation, ReferencesForm, WorkoutPreview), registro (Log, LogDetail), Records e RecordsTab, router lazy (routes.ts, TrainingRouter), nav.training + riga in shell/destinations.ts.
Da fare: ZonesTab.tsx (CS da migliori tempi con packages/science criticalSpeed; soglia inferiore LT1 «non disponibile: serve una decisione») e GoalsTab.tsx (avanzamento non calcolabile: Goal senza soggetto); catalogo messages.ts da completare con le chiavi e./s./i./r./x./log./rec./p. usate dai componenti; Log.module.css/Training.module.css (aggiungere .segment, .actionRow, .history); ripulire Records.tsx (import duplicati, div vuoto); typecheck/lint, test unit con createTestRuntime, e2e tools/e2e/tests/training.spec.ts (E2E_PORT=4430), screenshot, budget, backlog SNW-440+ in LEGACY_MAP.csv.
