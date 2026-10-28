task: V0.5 UI — Check-in (peso e dati del giorno, correzione), Progress (trend peso, riepilogo nutrizionale, grafici essenziali) ed Energy da packages/science
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: apps/web/src/features/checkin (nuovo), apps/web/src/features/progress (nuovo), righe di rotta lazy in apps/web/src/routes.tsx, dipendenze apps/web (@sinew/science) e tools/e2e (axe-core), test in tools/e2e/tests/checkin-progress.spec.ts
status: review
progress: 100%
updated: 2026-10-28
notes: rotte /checkin /progress /energy /energy/profile. Energy: RMR (SCI-EN-01) e TDEE osservato (SCI-EN-06); fattoriale non disponibile (manca la tabella MET, SNW-312). Profilo = record `profile` validato nell'app (SNW-310). Backlog SNW-310..317. Da integrare: link di navigazione (AppShell/NAV_ITEMS non toccati) e conflitti su routes.tsx con gli altri slice.
