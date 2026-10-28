task: v0.5 correzioni dell'audit domain/data (A1 lato client, M1, M2, M4, M5, B1, B2, B4, B6 + sospetti nel perimetro)
owner: sub-agente Claude (sessione …01EdSFFM3mtQwW2xER11Pgty) lanciato dal coordinatore
branch: agent/fix-night (SOLO LOCALE, non pushato)
paths: packages/domain, packages/data
status: review
updated: 2026-10-28
progress: 100%
notes: test-first, un commit per difetto (ogni test visto fallire prima della correzione). Verifica dalla radice: pnpm lint verde, pnpm -r typecheck verde, domain 1079, data 779, sync 94, science 53 test verdi.
  Fatto: A1 client (limiti iterativi 64 livelli / 1 MiB in validateRecord, checkRecord non lancia, quarantena riga per riga in ingest e backup, canonicalJson iterativo); M1 (frazione esatta BigInt, scaleMoney(m, f, divisore?)); M2 (voci con kcal ignote pesano 1/n); M4 (data.id = chiave nelle collezioni con schema); M5 (ordine giorno → recordedAt? → aggiunte → id, recordedAt opzionale in stock_movements); B1 (takeAmount, tolleranza 1e-9); B2 (quarto decimale zero); B4 (weekday helpers in calendar.ts); B6 (MAX_TYPED_QUANTITY = 1e6 nella base, solo nel parser); sospetto 1 putRecords stale confermato e corretto; sospetto 3 slot maiuscole non confermato (test); sospetto 5 troncamento percorsi R12 confermato e corretto (pathKey).
  API pubbliche cambiate (aggiunte, retrocompatibili, da approvare): MAX_RECORD_DATA_DEPTH, MAX_RECORD_DATA_LENGTH (@sinew/data); scaleMoney terzo parametro opzionale, StockMovement.recordedAt?, MAX_TYPED_QUANTITY (@sinew/domain). Comportamento: validateRecord rifiuta data.id ≠ chiave e record oltre i limiti; coperture M2.
  RICHIESTE ALLA PRINCIPALE (fuori perimetro, non toccate):
  - apps/web test da aggiornare: features/foods/recipes.test.tsx:121 (M2: ora «copertura 50%» invece di «dato incompleto», rivedere il compenso SNW-334); features/pantry/kitchen.test.ts:13 «DOMAIN LIMIT, reproduced» (M5: ora reversed dà 60, va invertito) e togliere l'ordinamento di sanitizeLedger; le azioni che scrivono movimenti passino recordedAt: ctx.now().
  - A1 server: stesso limite (profondità 64, 1 MiB) in push_records con ADR; A1 sync: SyncEngine.run/cycle deve emettere lo stato anche se lancia, e gestire la promessa di syncNow.
  - M3 (proposta): un solo selettore currentPrice in @sinew/domain (asOf più recente, poi stamp/id) usato da readPrices e currentPrices, priceIdFor(foodId) anche in FoodEditor, migrazione che fonde i duplicati.
  - B3 (proposta): restampFuture chiama store.restamp(...), eliminare il percorso replaceAll e il tipo Restamp duplicato.
  - B5 (proposta): un messaggio i18n per ogni OffError.kind in OffPreviewPage/OffSearchPage; message solo per i log.
  - putRecords: resta una finestra teorica tra la lettura degli stamp e la scrittura (altra scrittura concorrente): serve una scrittura condizionale «tutto o niente» nello store (cambio di LocalStore).
  - M2: è una scelta di metodo sulla copertura; registrarla dove la principale ritiene (ADR o SCIENTIFIC_METHODS).
  - Sospetti non trattati (fuori dal compito): 2 dietReport.topByFrequency kcal 0 per ignoto; 4 restampFuture crash (sync); 6 legacy_imports senza schema. Il 7 (nessun limite di dimensione) è coperto da A1.
  - Preesistente: workoutedit.test property instabile vista in baseline, poi corretta dalla principale (cf8eb55) e assorbita col rebase.
