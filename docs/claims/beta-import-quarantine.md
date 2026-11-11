task: Beta residui migrazione Engine - mappatura impostazioni (SNW-924), integratori (SNW-923, solo proposta), schermata quarantena e conflitti (SNW-925)
owner: sub-agente beta-import-quarantine (sessione Claude, worktree locale)
branch: ai/beta/import-quarantine (SOLO LOCALE, non pushato)
paths: packages/data/src/legacy-settings.ts, packages/data/src/legacy-resolve.ts, packages/data/src/legacy-apply.ts, packages/data/src/legacy-body.ts, packages/data/src/legacy-import.ts, apps/web/src/features/import, apps/web/src/routes.tsx, tools/e2e/tests/import-quarantine.spec.ts, docs/ENGINE_MIGRATION.md, docs/claims/beta-import-quarantine.md
status: in-progress
progress: 40%
updated: 2026-11-10
notes: backlog SNW-940..949; E2E_PORT 5320-5329. Solo fixture sintetiche; il vecchio Engine non si tocca (riferimento in sola lettura nello scratchpad).
