task: V0.5 audit di scala (dati sintetici grandi, test di scala, correzione dei punti caldi misurati)
owner: sessione Claude «01EdSFFM» (secondaria), notte
branch: agent/perf-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/test-support, packages/domain/src/scale.test.ts, packages/data/src/test-support, packages/data/src/scale.test.ts, packages/domain/src (solo ottimizzazioni interne), packages/data/src (solo ottimizzazioni interne), docs/PERFORMANCE.md, docs/claims/v05-perf.md
status: review
progress: 100%
updated: 2026-10-28
notes: Fatto: generatore sintetico 5 anni (dominio + dati), suite di scala (dominio 18 test, dati 8), correzioni interne a ledger/projection/autoplan/checkin (indici per cibo e per giorno; API pubbliche invariate, 919 test dominio e 630 dati verdi), docs/PERFORMANCE.md. Nessuna correzione necessaria nel livello dati (lineare). DA APPROVARE (principale): esportare indexLedger/stockLevelIndexed (o un stockLevels a lotto) da @sinew/domain per la dispensa con migliaia di cibi (stockLevel singolo ~9 ms su 15 000 movimenti); caricamento per finestre di date e Web Worker (vedi PERFORMANCE.md). Nuovi file di test-support in domain e data; data importa il generatore del dominio con un path relativo (solo test).
