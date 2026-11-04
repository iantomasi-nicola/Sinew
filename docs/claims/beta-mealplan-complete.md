task: Piano pasti completo (SNW-371): copia/incolla di un pasto, libreria laterale, confezione intera/mezza, costo pasto/giorno, blocco voci e riempi i buchi
owner: sub-agente Sonnet (principale sinew-b5 integra)
branch: ai/beta/mealplan-complete (SOLO LOCALE, non pushato)
paths: apps/web/src/features/mealplan, apps/web/src/features/training/planHistory.ts, apps/web/src/history, tools/e2e/tests/mealplan.spec.ts
status: review
progress: 100%
updated: 2026-11-04
notes: gia presenti prima: copia/sposta/scambia giorno, scambia pasti, sposta voce, drag giorno/voce in settimana, undo/redo (Ctrl+Z), auto-scroll. Fatto: 1 copy/paste pasto (MealClip, clipboard.ts); 2 libreria (?library=1, Library.tsx, library.ts; ricetta = ingredienti per 1 porzione; alternativa non-drag col + che apre l'add sheet con ?pick=); 3 chip 1/½ confezione (PackChips); 4 costo pasto/voce/giorno (prezzi food_prices, almeno/~/-); 5 blocco da foglio voce + «Riempi i buchi» dalle abitudini (FillSheet, autoPlan source=habits, revisione voce per voce); SNW-443 parziale (history/stepHistory.ts). Non fatto: riempimento verso i target (SNW-601, serve cambio dominio/dati), copia/incolla di giorno con i tasti (SNW-600). Backlog SNW-600..604.
