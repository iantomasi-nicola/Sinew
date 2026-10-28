task: V0.5 SNW-296 alimento da foto del prodotto, parte pura (GTIN da scansione, lettura per campo read/estimated, unione di più foto, proposte con provenienza etichetta/stima, lettura tollerante della risposta JSON)
owner: sessione Claude «01EdSFFM» (secondaria, sub-agente), notte
branch: agent/photo-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/photofood.ts, packages/domain/src/photofood.test.ts, packages/data/src/ai-photo.ts, packages/data/src/ai-photo.test.ts, docs/claims/v05-photo-food.md (+ righe in coda a packages/domain/src/index.ts e packages/data/src/index.ts, export `kcalFromKj` in offmap.ts)
status: in-progress
progress: 5%
updated: 2026-10-28
notes: prenotazione creata; analisi del codice esistente (proposal.ts, offmap.ts, ai-records.ts) e del vecchio Engine (aiLabel, handleLabelAI, labelcmp, f09) fatta.
