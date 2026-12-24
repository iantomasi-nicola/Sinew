task: Prova dell'importazione dal vecchio Engine - fixture grande, fuzz, annullamento, confronto numerico, mappa del non importato, guida utente
owner: sub-agente engine-import-proof (sessione Claude, worktree locale)
branch: ai/beta/engine-import-proof (SOLO LOCALE, non pushato)
paths: packages/data/src/legacy-undo.ts, packages/data/src/legacy-compare.ts, packages/data/src/test-support/legacy-large-fixture.ts, packages/data/src/legacy-*.test.ts, apps/web/src/features/import, docs/ENGINE_IMPORT_GUIDE.md, docs/ENGINE_MIGRATION.md, docs/LEGACY_MAP.csv, docs/claims/engine-import-proof.md
status: in-progress
progress: 5%
updated: 2026-12-24
notes: E2E_PORT 5130-5139. Solo fixture sintetiche; il vecchio Engine si legge soltanto. Backlog SNW-30xx.
