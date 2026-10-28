task: V0.5 — test end-to-end della catena completa (SNW-284): Open Food Facts → Foods → Recipes → Meal Plan → Pantry → Shopping List → acquisto → consumo → Check-in + intervals.icu → Progress, con quantità, nutrienti, persistenza (reload) e offline verificati
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: tools/e2e/tests/chain.spec.ts (nuovo) + support/ (helper nuovi), correzioni minime ai selettori/test se emergono bug
status: in-progress
progress: 70%
updated: 2026-10-28
notes: i valori attesi si calcolano A MANO nel test (indipendenti dal dominio). Bug trovati nelle schermate/pacchetti: test che li riproduce + report, non fix in packages/*.
