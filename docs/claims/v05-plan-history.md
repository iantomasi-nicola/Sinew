task: V0.5 planner pasti/allenamenti, parte pura (cronologia undo/redo generica, modelli di settimana, ponte week_templates) per SNW-286/289
owner: sessione Claude «01EdSFFM» (secondaria, sub-agente), notte
branch: agent/hist-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/history.ts, packages/domain/src/history.test.ts, packages/domain/src/weektemplate.ts, packages/domain/src/weektemplate.test.ts, packages/data/src/template-records.ts, packages/data/src/template-records.test.ts, docs/claims/v05-plan-history.md (+ righe in coda a packages/domain/src/index.ts e packages/data/src/index.ts; helper esportati da mealplan.ts e domain-records.ts; conteggi collezioni nei test)
status: review
progress: 100%
updated: 2026-10-28
notes: verificato dalla radice: `pnpm lint`, `pnpm -r typecheck`, dominio 737 test, dati 610 test verdi.
- A) `history.ts`: `History<T, L>` (past/present/future, limite), createHistory/push/undo/redo/canUndo/canRedo/undoLabel/redoLabel/currentState/batch (batch = una sola voce, si ferma al primo rifiuto). Etichette generiche (dati, mai testo UI).
- B) `weektemplate.ts`: `WeekTemplate {id,name,entries[{offset 0..6,slot,ref}]}`, `createWeekTemplate`, `weekToTemplate(items, monday, name, id)` (NOTA: ho aggiunto `id` come 4o parametro perche il modello e un record), `applyTemplate(template, items, monday, newIds, {mode: replace|add, respectLocked})` -> `{items, created, removed, skipped}`. Riusa `copiesOf`, `createPlanRef`, `blank`, `isMonday`, ora esportati da mealplan.ts (non dall'indice); `createPlanItem` ora passa da `createPlanRef` (comportamento invariato, test aggiunti).
- C) `template-records.ts`: collezione `week_templates`, `TEMPLATE_COLLECTION_SCHEMAS` incluso in `ALL_DOMAIN_COLLECTION_SCHEMAS` (ora 15 collezioni: aggiornati training-records, off-records, v05-flow test). `domain-records.ts`: estratti `PlanRefDataSchema`/`planRefToData`/`planRefFromData` (riuso, nessuna logica doppia).
- Decisioni da confermare: respectLocked=true non rimuove le voci bloccate e salta le voci del modello su un giorno+slot occupato da una bloccata (riportate in `skipped`); false in replace cancella anche le bloccate. Id gia usati (anche di voci rimosse) rifiutati. Settimana vuota = `empty-template`. Nome max 80. Il modello e solo pasti (non allenamenti).
- API nuove in coda agli indici (solo aggiunte).
