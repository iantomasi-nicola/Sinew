task: V05 Misure corporee (circonferenze): dominio, ponte dati, importatore legacy
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente in worktree locale /home/user/wt-body
branch: agent/body-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/bodymeasure.ts(+test), packages/data/src/measure-records.ts(+test), packages/data/src/legacy-body.ts, packages/data/src/legacy-plan.ts, packages/data/src/legacy-import.ts, packages/data/src/test-support/legacy-fixture.ts, index.ts (solo export in coda), test che contano le collezioni
status: in-progress
progress: 30%
updated: 2026-10-28
notes: Engine salva `body.m[AAAA-MM-GG] = { neck, shoulders, chest, waist, hips, armR, armL, thighR, thighL, calf }` in cm, solo valori > 0, un record per giorno con piu siti. `logm[mese].days[data]` NON contiene misure (verificato nel sorgente). Nessuna formula fisiologica (vita/altezza e vita/fianchi del legacy NON si importano: sono del registro scientifico).
