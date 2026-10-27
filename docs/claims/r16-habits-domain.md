task: R16 habits domain (most-used report and pre-fill from the meal log)
owner: sessione Claude «01EdSFFM» (secondaria)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/domain/src/habits.ts, packages/domain/src/habits.test.ts
status: review
updated: 2026-10-27
notes: `habitFrequencies` (voci e giorni per alimento/ricetta in una finestra), `habitsForSlot` (cosa si mangia di solito in un pasto, con quantità usuale = mediana inferiore di valori davvero registrati, unità più usata), `lastDays`. Nessuna formula fisiologica. Copre SNW-073 (parte abitudini) e la precompilazione «aprirla meno». Costi: già in `recipeCost`/`planItemCost`. Manca la schermata (UI).
