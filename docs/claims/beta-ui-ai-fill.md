task: Compila con AI nell'editor alimento: campi vuoti, correzione di valori sbagliati, stima del prezzo, sempre con revisione prima di applicare (decisione utente: «da non perdere»)
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: apps/web/src/features/foods (editor, pulsante e revisione), apps/web/src/features/ai, tools/e2e/tests/aifill.spec.ts
status: review
progress: 100%
updated: 2026-11-04
notes: segue docs/UI_PLAYBOOK.md; packages/* non toccati. Fatto: rotte /foods/ai-fill e /foods/ai-fill/review, selezione per riga con Accetta/Rifiuta tutti, prezzo AI con provenienza (FoodForm.priceAiAt), test unit (63) ed e2e aifill.spec (30). Backlog SNW-500..504; vedi AGENT_HANDOFF «Compila con AI».
