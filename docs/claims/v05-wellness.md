task: V05 Dati giornalieri di check-in (benessere): dominio, ponte dati, intervals.icu, importatore legacy
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente notturno in worktree locale /home/user/wt-wellness
branch: agent/wellness-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/wellness.ts(+test), packages/data/src/wellness-records.ts(+test), packages/domain/src/intervalsicu.ts, packages/data/src/icu-records.ts, packages/data/src/legacy-body.ts, packages/data/src/legacy-import.ts, packages/data/src/test-support/legacy-fixture.ts, index.ts dei due pacchetti (solo export in coda), test che contano le collezioni
status: review
progress: 100%
updated: 2026-10-28
notes: nessuna interpretazione fisiologica, nessuna formula; fixture sintetiche. Verificato: pnpm lint, pnpm -r typecheck, test di domain (928) e data (639) verdi.

Fatto
- Dominio `wellness.ts`: `DailyWellness` (tutti i campi opzionali; ogni lettura con `source` user|intervals|device e `provenance` derivata: user -> user, altrimenti measured). Campi: riposo (bpm), HRV (ms, con `method` rmssd|sdnn|unspecified dichiarato dalla fonte, mai convertito), sonno MISURATO (minuti interi, 0 = non registrato), acqua (ml, 0 ammesso), DOMS 0-10 interi (una sola scala, `DOMS_SCALE`), umore/energia/stress/produttivita 1-5, nota di max 140 caratteri. DOMS e journal solo `user`. `mergeWellness(salvato, remoto)`: un valore digitato non viene mai sovrascritto, il remoto diverso resta come `alternative`; remoto su remoto: vince il nuovo; idempotente. `wellnessSeries` (continua per giorno, HRV richiede il metodo e non mescola metodi) e `wellnessAverage` (riusa `movingAverage`).
- Dati `wellness-records.ts`: collezione `daily_wellness` (un record per giorno, schema tollerante, null = assente), in `ALL_DOMAIN_COLLECTION_SCHEMAS` (ora 17).
- intervals.icu: `restingHR`, `hrv`, `sleepSecs` -> `IcuImport.wellness` (fonte intervals, HRV `unspecified`, secondi -> minuti al minuto piu vicino), fusi con `storedWellness`; nuove ragioni `zero-wellness`, `invalid-wellness`, `wellness-kept-local`; tolta `no-domain-type` (non piu usata). `icuToRecords` accetta `wellness` (lo stato salvato) ed emette bozze `daily_wellness` solo se nuove o diverse. Peso e passi invariati.
- Importatore R12: `legacy-wellness.ts`. `logm.rhr/hrv/sleep(ore)/water/jr.{p,m,e,s,n}` -> un record `daily_wellness` per giorno (path `<giorno>#wellness`, id v5), tutto come digitato dall'utente (il vecchio log non dice la fonte: cosi un intervals.icu successivo non lo sovrascrive). Come nel vecchio Engine conta solo cio che e > 0 (journal intero 1-5). Parita: valori mostrati = campi importati + in quarantena, somma acqua, somma bpm.

Decisioni da confermare / avvisi per la principale
1. DOMS del vecchio Engine = per ZONA (10 aree x livello 1-3, `jr.d`), non un numero al giorno: non si sommano ne si indovinano, restano in quarantena (`#wellness.jr.d`). Se si vuole mantenere il dato per zona serve un modello diverso (decisione di prodotto). `jr.f` (sensazione dell'allenamento) in quarantena: nessun campo.
2. Restano SCARTATE per decisione: stima del sonno (`settings.sleep`), pisolini/batteria (`nap*`, `settings.feat.battery`).
3. Il sonno e le misure legacy sono tutti `user` perche il vecchio log non traccia la fonte (a volte erano riempiti da intervals.icu).
4. L'HRV di intervals.icu e `unspecified`: il tipo di misura non e dichiarato nel payload e non e stato verificato sulla documentazione.
5. Passi, caffe, integratori del log legacy restano in `#log` (non toccati qui).
6. Conteggi delle collezioni (17) aggiornati in off-records, training-records, v05-flow test: da riallineare al merge con gli altri rami.
7. Aggiunta additiva a `@sinew/domain`/`@sinew/data` (nuovi export in coda; `IcuImport.wellness` e `IcuImportOptions.storedWellness` nuovi campi; `LEGACY_TARGET_COLLECTIONS` ha una voce in piu; ragione `no-domain-type` rimossa).
