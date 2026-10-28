task: V05 Parser puro del testo di quantità digitato («½», «1 1/2», «2 x 125 g») + formatQuantityText + suggestUnits
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente in worktree locale /home/user/wt-qty
branch: agent/qty-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/quantitytext.ts, packages/domain/src/quantitytext.test.ts
status: in-progress
progress: 5%
updated: 2026-10-28
notes: prenotazione creata. Nuove API pubbliche del dominio (da approvare dalla principale): parseQuantityText, formatQuantityText, suggestUnits (aggiunte in coda a index.ts).
