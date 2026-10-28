task: R16 report costi e prezzi osservati, parte pura (observedPrices, spendBy, planCostVsSpend, recurringExtras)
owner: sessione Claude «01EdSFFM» (secondaria, sub-agente), notte
branch: agent/spend-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/spending.ts, packages/domain/src/spending.test.ts, docs/claims/v05-spending.md, docs/DIFFERENTIAL.md (sezione prezzi osservati) (+ riga in coda a packages/domain/src/index.ts; piccoli export in ledger.ts `activeMovements` e mealplan.ts `mondayOf`)
status: review
progress: 100%
updated: 2026-10-28
notes: verificato dalla radice: `pnpm lint`, `pnpm -r typecheck`, dominio 848 test verdi.
- `spending.ts`: `observedPrices` (prezzo pagato per la quantità acquistata in unità base, source observed, unconfirmed; reversal esclusi; senza paid o paid 0 non è un'osservazione; valute mai mescolate), `priceViews(history, N)` = ultimo e mediana degli ultimi N (mediana = un acquisto vero, pari numero: il più basso dei due centrali; N 1..50), `spendBy(movements, foods, period, day|week|month|food|aisle)` (periodo inclusivo, validato, max 3660 giorni; acquisti senza paid in `unpriced`, totale `null` se nulla è prezzato; gruppi solo se presenti), `planCostVsSpend(weekTotals, report)` (differenza over/under/even in centesimi, `partial`; settimana senza acquisti = 0 vero, solo non prezzati = ignoto), `recurringExtras(extras, purchaseDays)` (ultimo acquisto + intervallo dichiarato; coerente con `dueExtras`, verificato giorno per giorno).
- Piccoli export in file esistenti (solo aggiunte): `activeMovements`/`PlainMovement` in ledger.ts (acquisti non annullati, annullo ripetuto tollerato come in stockLevel) e `mondayOf` in mealplan.ts (isMonday ora usa lo stesso weekdayIndex). Indice: solo righe in coda.
- Decisione da confermare: i valori di `SpendError` (nuovi: invalid-period, invalid-group, invalid-window, invalid-date, period-mismatch). docs/DIFFERENTIAL.md aggiornato (D-07, elenco di ciò che manca).
