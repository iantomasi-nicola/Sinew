task: V05 Misure corporee (circonferenze): dominio, ponte dati, importatore legacy
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente in worktree locale /home/user/wt-body
branch: agent/body-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/bodymeasure.ts(+test), packages/data/src/measure-records.ts(+test), packages/data/src/legacy-body.ts, packages/data/src/legacy-plan.ts, packages/data/src/legacy-import.ts, packages/data/src/test-support/legacy-fixture.ts, index.ts (solo export in coda), test che contano le collezioni
status: review
progress: 100%
updated: 2026-10-28
notes: Engine salva `body.m[AAAA-MM-GG] = { neck, shoulders, chest, waist, hips, armR, armL, thighR, thighL, calf }` in cm, solo valori > 0, un record per giorno con piu siti. `logm[mese].days[data]` NON contiene misure (verificato nel sorgente). Nessuna formula fisiologica (vita/altezza e vita/fianchi del legacy NON si importano: sono del registro scientifico).

## Fatto
- Dominio `bodymeasure.ts`: 10 siti chiusi, cm, `provenance: measured`, `source: user`; `measurementSeries` (un valore al giorno, l'ultimo inserito vince), `measurementChange` (ultimo meno primo nella finestra, null con meno di 2 valori), `measurementChangeBetween`, `measurementAverage` (riusa `movingAverage`; in `checkin.ts` solo `export` di `daysOf`).
- Dati: `body_measurements` (`valueCm`), in `ALL_DOMAIN_COLLECTION_SCHEMAS` (16 collezioni).
- Importatore: `body.m[giorno][sito]` -> un record per sito e giorno (path `body/m/<giorno>#<sito>`); valori vuoti/0 saltati; il resto in quarantena; parita su conteggio e somma cm. `logm` non ha misure nel vecchio Engine.
- Non importati di proposito: rapporti vita/altezza e vita/fianchi del legacy (registro scientifico).
