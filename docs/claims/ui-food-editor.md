task: Schermata «modifica alimento» compatta e veloce: niente sezioni ripiegabili, campi tutti visibili in una griglia compatta, azioni Scan/Foto allineate al campo (richiesta dell'utente 4/11: «tutto ancora grezzo… togli i menù richiudibili in edit food… compatta e super usabile… correggi il pulsante non allineato»)
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: apps/web/src/features/foods (FoodForm, FoodEditor, FoodEditPage, stili, test), packages/ui (SOLO un'azione finale nel Field + test), tools/e2e/tests/foods.spec.ts e capture.spec.ts (selettori)
status: review
progress: 100%
updated: 2026-11-04
notes: una sola modifica a packages/ui autorizzata dalla principale: slot di azione finale nel Field (allineato al campo, non alla riga con l'etichetta).
done: editor alimento senza sezioni ripiegabili, Field con action, lettera e foto del Food ripassate al salvataggio (SNW-495 per la parte del modulo). Verifiche: lint, typecheck, test ui 198 e web verdi, budget JS 103,6 KB, e2e completo 248 verdi per 3 volte (porta 4450). Screenshot prima e dopo in scratchpad/foodedit/before e after.
