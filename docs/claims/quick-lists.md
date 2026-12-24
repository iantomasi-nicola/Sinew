task: swipe «Comprato» nella Lista della spesa e nella modalità supermercato, swipe «Finito» nella Dispensa (SNW-1455, SNW-1456)
owner: sub-agente quick-lists (sessione cloud Claude del 24/12)
branch: ai/beta/quick-lists
paths: apps/web/src/features/shopping, apps/web/src/features/pantry, apps/web/src/components/SwipeBack.tsx, packages/ui/src/components/List.*, tools/e2e/tests/list-swipe.spec.ts, docs
status: done
progress: 100%
updated: 2026-12-24
notes: commit locali, nessun push. Ricadute: ListItem.swipeTone («remove» / «done»); componente SwipeBack condiviso (usato anche dal Piano).
