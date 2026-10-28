task: V1 import ricetta da foto/testo/link, parte pura (lettura tollerante della risposta JSON del modello, abbinamento ingredienti agli alimenti, proposta di ricetta e di nuovi alimenti da completare, riconoscimento del formato di un link)
owner: sessione Claude «01EdSFFM» (secondaria, sub-agente), notte
branch: agent/recipe-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/recipeimport.ts, packages/domain/src/recipeimport.test.ts, packages/data/src/ai-recipe.ts, packages/data/src/ai-recipe.test.ts, docs/claims/v05-recipe-import.md (+ righe in coda a packages/domain/src/index.ts e packages/data/src/index.ts)
status: in-progress
progress: 75%
updated: 2026-10-28
notes: prenotazione creata; letti CLAUDE.md, AI_BOUNDARIES, V05_BRIEF, LEGACY_REUSE, claim AI e foto, proposal/photofood/recipe/food/quantitytext/offmap, ai-records/ai-photo, e in Engine `ri-go`/`ri-make`/`recipeFromHTML`, tests/ai-import.test.js e docs/review/area02-foods.md #11, #12, #23.
