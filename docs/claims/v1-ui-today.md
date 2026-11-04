task: Oggi con dati veri (kcal mangiate vs piano e limiti, pasto successivo, allenamento di oggi, ultimo peso e trend, voci da comprare) + scorciatoie dell'icona della PWA (manifest shortcuts)
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: apps/web/src/routes/Today* e apps/web/src/features/today (nuovo), apps/web/vite.config.ts (solo manifest shortcuts), tools/e2e/tests/today.spec.ts
status: review
progress: 100%
updated: 2026-11-04
notes: segue docs/UI_PLAYBOOK.md; mai toccare packages/domain|data|sync|science se non scritto qui.

done: Oggi con dati veri (apps/web/src/features/today + routes/Today.tsx), scorciatoie del manifest (apps/web/src/pwa/shortcuts.ts, note d'uso in docs/SETUP.md), ?planned=<id> in /workout (Choose.tsx), e2e today.spec.ts. Verifiche: lint, typecheck, 654 test web, build+budget (103,7 KB), e2e 260 verdi x3. Backlog SNW-520..526 in LEGACY_MAP.csv.
