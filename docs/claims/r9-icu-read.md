task: R9/R15 intervals.icu in lettura (parte pura, senza rete): eventi WORKOUT → allenamenti pianificati (script tradotto nel nostro linguaggio solo quando certo), attività con una fonte per sessione, benessere (peso, passi) con provenienza; corpo della richiesta per «Invia a intervals.icu» costruito ma mai inviato; schema Zod di ingresso con quarantena
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente notturno in worktree locale
branch: agent/icu-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/intervalsicu.ts, packages/domain/src/intervalsicu.test.ts, packages/data/src/icu-records.ts, packages/data/src/icu-records.test.ts, packages/data/src/name-uuid.ts, packages/data/src/name-uuid.test.ts (in index.ts dei due pacchetti si appendono solo export)
status: review
updated: 2026-10-28
notes: nessuna rete, nessun orologio, nessuna formula fisiologica; fixture solo sintetiche. Verificato: pnpm lint, typecheck e test di domain (485) e data (350) verdi.

Fatto
- Dominio `intervalsicu.ts`: `fromIntervals` (eventi → `RemoteWorkout` per `mergeRemote`; attività → `Activity` source "intervals" con id da chiave stabile, `pairedEventId` e `origin`; benessere → `DailySteps` {source intervals, provenance measured, scope whole-day} e `WeighIn` source intervals solo con `importWeight` e mai su un giorno che ha già una pesata manuale/bilancia). Ogni elemento diventa un valore o lascia una voce in `untranslated` con motivo. `icuDescriptionToWorkout` / `workoutToIcuDescription` (traduzione nei due sensi, solo sottoinsieme certo, verificata dal nostro parser; proprietà di andata e ritorno). `buildIcuUpdate(planned, previous)` costruisce il corpo create/update con SOLO i campi cambiati; rifiuta se il workout non è `needs-send`. Nessun invio.
- Dati `icu-records.ts`: schemi Zod d'ingresso per elemento (null = assente; un elemento invalido va in `quarantined` con motivo di una riga e payload originale, gli altri proseguono); `icuToRecords` → bozze per `putRecord` nei ponti esistenti `planned_workouts` e `weigh_ins`, solo se nuove o diverse (seconda lettura identica = zero bozze); conflitti e `missingRemote` da `mergeRemote`. `name-uuid.ts`: UUID v5 (SHA-1) per id deterministici, testato su vettori RFC/FIPS e contro Web Crypto.

Doppio conteggio energetico (prevenzione, senza formule)
- I passi sono marcati `scope: "whole-day"`: includono quelli fatti durante le attività registrate. Chi stima il NEAT dai passi deve togliere quelli delle attività (scelta scientifica, non fatta qui).
- Un'attività che è il ritorno di un caricamento di Sinew (`external_id` in `ownExternalIds`) non si conta: `echo-of-local-session`.
- Le kcal di un'attività restano il numero del dispositivo (`energyKcal`), con `origin` dell'uploader; più registrazioni della stessa sessione si fondono con `oneSourcePerSession` (già nel dominio).

Non verificato (nessuna rete, nessuna documentazione ufficiale letta in questa sessione)
- Nomi dei campi dell'API: presi dal vecchio Engine (`icu-direct.js`), non dalla documentazione ufficiale. Id evento numerico, id attività stringa ("i…"): accettati entrambi come testo.
- Sintassi dei workout di intervals.icu: `m` = minuti, `mtr` = metri, `km`; `Zn`; `N% Pace`; `N%` = % FTP; `ramp A-B%`; ripetizioni con intestazione `Nx` chiusa da riga vuota. Da confermare sulla documentazione/su un account di prova. Quello che non è certo resta testo opaco.
- Che un evento di sola data arrivi con `T00:00:00` (qui mezzanotte = «nessun orario»).

Decisioni da confermare (principale / utente)
1. Mappa sport: Run/VirtualRun/TrailRun→running, Ride/VirtualRide/MountainBikeRide/GravelRide→cycling, Swim, Walk, Hike, WeightTraining→strength, Rowing; gli altri tipi restano il nome di intervals.icu (con nota). Calisthenics si invia come WeightTraining e torna come "strength": per `oneSourcePerSession` una sessione "calisthenics" locale e la sua copia "strength" non coincidono. Serve un elenco canonico degli sport nel dominio.
2. Traduzione: `Z2 HR`, `Z2 Pace`, `% HR`, intervalli `60-80%` (che in intervals.icu sono un intervallo, non una rampa), cadenza, testo libero, righe di forza → opachi. Le intestazioni Warmup/Main set/Cooldown si scartano. Il `%` nudo vale FTP solo per i tipi bici.
3. Peso da intervals.icu: importato solo con `importWeight` (default spento, SNW-202); grasso corporeo mai importato (SNW-203); 0 passi = non registrato (`zero-steps`), non zero.
4. Durata del pianificato: `moving_time` se c'è; altrimenti la durata del nostro script solo se esatta; mai stimata. Rimuovere la durata localmente non si può inviare (`duration-removed`).
5. `buildIcuUpdate` per un testo opaco modificato lo invia così com'è; se il testo diventa il nostro linguaggio, lo stampa nella sintassi di intervals.icu o rifiuta (`script-not-representable`).

Cosa manca / richieste per la principale
- `mergeRemote` (trainingplan.ts, non mio) dà ai nuovi remoti l'id `intervals:<externalId>`, che NON è un UUID e quindi non può diventare un record: `icuToRecords` lo ri-identifica con l'UUID v5 dello stesso evento. Proposta: un parametro opzionale `idFor(externalId)` in `mergeRemote`, così la ri-identificazione sparisce.
- Nessun ponte per `activities` e per i passi giornalieri: `icuToRecords` li restituisce come valori di dominio con id stabili, pronti per la cache quando esisteranno le collezioni (decisione sul contratto dei record).
- Riposo/RHR/HRV/sonno: nessun tipo di dominio (`no-domain-type`).
- Il ritorno dei dati da intervals.icu verso la quarantena dello store: `QuarantineSource` ha solo "remote" | "backup"; chi chiama userà "remote" + "invalid-record" finché non si decide altro.
- `opt` (spread di un campo opzionale) è ripetuto in `icu-records.ts` come in `training-records.ts` (lì non esportato).
- Rete, chiave API, scheduler di lettura e interfaccia (pulsante «Invia a intervals.icu» con conferma) non fanno parte di questo compito.
