task: V0.5 UI — Dispensa e Lista della spesa: lista generata da piano e ricette, sottrazione dispensa, confezioni/prezzi, extra, spunta che aggiorna la dispensa con annulla
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t (worktree locale del sub-agente, non pushato)
paths: apps/web/src/features/pantry, apps/web/src/features/shopping (nuovi), righe di rotta lazy in apps/web/src/routes.tsx, test in tools/e2e/tests/pantry-shopping.spec.ts
status: in-progress
updated: 2026-10-28
progress: 60%
notes: usa in SOLA LETTURA packages/domain, packages/data, packages/science, packages/ui. Testi in cataloghi propri (useCatalog) per non toccare messages.ts e il budget iniziale. Non toccati AppShell/NAV_ITEMS.
