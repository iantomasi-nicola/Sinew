task: V05 Parser puro del testo di quantità digitato («½», «1 1/2», «2 x 125 g») + formatQuantityText + suggestUnits
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente in worktree locale /home/user/wt-qty
branch: agent/qty-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/quantitytext.ts, packages/domain/src/quantitytext.test.ts
status: review
progress: 100%
updated: 2026-10-28
notes: fatto: parseQuantityText, formatQuantityText, suggestUnits (73 test, incl. fast-check). Lint, typecheck, test verdi. Decisioni: cl/dl→ml (multipli metrici esatti); cucchiaio/etto/oz → unsupported-unit (nessuna conversione dichiarata nel Food); «1.500» ambiguo → rifiutato; con context.food l unità deve essere convertibile (amountInBasis). Engine non ha un parser (solo num()=parseFloat, testo vuoto→0: non ereditato). Nuove API pubbliche (aggiunte in coda a index.ts) da approvare dalla principale.
