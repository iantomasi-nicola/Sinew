task: V0.5 test di flusso a livello dominio+dati (versione senza interfaccia dell'e2e SNW-284)
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente notturno in worktree locale
branch: agent/flow-night (SOLO LOCALE, non pushato)
paths: packages/data/src/v05-flow.test.ts, packages/data/src/test-support/v05-flow.ts, docs/claims/v05-flow.md, packages/domain/src/checkin.ts (solo weightSeries) e checkin.test.ts
status: review
updated: 2026-10-28
progress: 100%
notes: vedi sotto. Verificato: pnpm lint, typecheck e test di domain (529) e data (493) verdi. Nessuna API pubblica cambiata; nessuna formula fisiologica; nessuna rete (spy su fetch che fa fallire il test).

# Cosa copre il flusso (`packages/data/src/v05-flow.test.ts`, 39 test)
Catena eseguita su memory store **e** su IndexedDB (fake-indexeddb), con numeri calcolati a mano nei commenti (valori letterali, mai l'output della funzione provata):
1. Prodotto OFF sintetico (`parseOffProduct` → `importOffProduct` → `foodToData` → `putRecord`): virgole decimali, fibre/saturi non dichiarati = `null` (non 0), sale da sodio dichiarato «derivato», porzione a parte, duplicati; uova con fibre = 0 misurato distinto da `null`.
2. Ricetta: nutrienti (kcal 620, P 23, C 122,8, F 3,6, sale 1,216), fibre/saturi con copertura 0 (mai 0), costo 113 cent.
3. Piano (`plan_items`): totali del giorno (791,6 kcal), costo parziale quando manca un prezzo.
4. Dispensa (`correction-add`, anche 0,5 l che resta 0,5 l e vale 500 ml).
5. Lista spesa: sottrae la dispensa giorno per giorno, confezioni intere (500 g, 400 g, 360 g = 6 uova, 500 ml), avanzi, prezzi al kg / a confezione / al pezzo, riga senza prezzo = costo ignoto (non 0), totale 450 cent «parziale», alimento coperto dalla dispensa elencato a parte.
6. Reload (nuovo contesto sullo stesso store): dati e lista identici.
7. Spunta acquisto (`purchaseMovement`, ripetuta con lo stesso id = un solo acquisto), ANNULLAMENTO (`reversalMovement`, due dispositivi con id derivato = un solo annullamento): la lista torna identica a prima; poi acquisto di tutto: spesa pagata = costo in lista (450).
8. Consumo effettivo: `meal_log` + `consumptionMovement` (id derivati dal log: rifare lo stesso consumo non duplica; interruzione tra log e movimenti recuperata da una riconciliazione); mangiare 3 uova invece di 2 pianificate; i pasti mangiati non riservano più scorta.
9. Check-in + intervals.icu sintetico (`icuToRecords`): peso solo dove non c'è una pesata sua, 0 passi = non registrato, passi `whole-day`, eco della propria sessione scartato, elemento senza id in quarantena, rilettura = 0 bozze, stessa sessione da due fonti contata una volta (`oneSourcePerSession` + `weeklyVolume`: 2 sessioni senza fusione, 1 con).
10. Progress: `dietReport` (medie, top per energia/frequenza, aderenza, giorno non registrato ≠ 0 kcal), `weightSeries`/`movingAverage`/`weeklyChange`, `habitFrequencies`, `targetDeltas` (sopra, sotto, «dato mancante»).
11. Secondo dispositivo con `ingestRemote` (due volte = una; riga invalida in quarantena) e backup `exportBackup`/`restoreBackup` su store vuoto: stesso mondo.
12. Ricalcolo: la lista è funzione pura di ricette, piano e scorte (cambio ricetta → 3 confezioni e 360 cent; piano ridotto → righe e prezzo mancante spariscono; scorta trovata → alimento esce; voci fuori finestra ignorate; stessa entrata = stessa uscita, input non toccati).

# Difetti trovati
## Corretto (test prima, poi fix, in `packages/domain`)
- **D1 `weightSeries`**: con due pesate lo stesso giorno vinceva «l'ultima in ordine di ingresso»; dopo una sync l'ordine è quello dell'id nello store, quindi un peso importato da intervals.icu poteva stare **sopra** una pesata scritta a mano dall'utente (regola confermata: «mai sopra una pesata esistente»). Ora una pesata `intervals` non sostituisce mai una `manual`/`scale`; tra le fonti dell'utente resta «l'ultima vince». Test: `checkin.test.ts` (riproduzione, falliva) e flusso (entrambi gli ordini di id).

## Aperti (nessun fix: toccano l'API pubblica o la semantica del registro; servono la principale / l'utente)
- **D2 Mancano i ponti per prezzi, attività e passi giornalieri.** `ALL_DOMAIN_COLLECTION_SCHEMAS` non ha `prices`, `activities`, `daily_steps` (né extra della spesa). Conseguenze: i prezzi (e il costo di lista/piano/ricetta) **non sopravvivono al reload** — il test li ripassa a mano; le attività e i passi di intervals.icu (`icuToRecords().activities/.steps`) esistono solo in memoria dopo la lettura, quindi **offline dopo un riavvio si perdono** finché non si rilegge la rete; un'attività inserita a mano non si può salvare. Riproduzione: `Object.keys(ALL_DOMAIN_COLLECTION_SCHEMAS)` (test «lists the collections that have a bridge» lo fissa). Proposta: collezioni `prices`, `activities`, `daily_steps` con `*ToData/*FromData` (nuove collezioni sincronizzate = decisione della principale, come `legacy_imports`).
- **D3 `FoodStockSpec.conversion` è una sola per alimento.** Un alimento con `pieceSize` **e** `packSize` (uova: 60 g il pezzo, 360 g la confezione) non si può contare in pezzi **e** in confezioni. Riproduzione: `stockLevel([{kind:"purchase", quantity: 1 pack}], { foodId, baseUnit:"g", conversion: conversionFor(eggs,"piece") })` → `{ ok:false, error:"incompatible-conversion"}`; con `conversionFor(eggs,"pack")` un movimento in pezzi dà lo stesso errore. Oggi funziona perché lo spunta acquisto scrive la quantità nell'unità base (`row.purchase.quantity`), ma una dispensa «aggiungi 6 uova» + «1 confezione» rompe `stockLevel` per quell'alimento e quindi tutta la lista (`shoppingNeeds` fallisce al primo errore). Fix possibile: più conversioni per alimento nella spec.
- **D4 Annullamento doppio = registro non valido.** Due annullamenti dello stesso acquisto con id diversi (due dispositivi offline che toccano «annulla») sono accettati dallo store (ogni record è valido da solo) ma `stockLevel` risponde `already-reversed` e **la lista della spesa intera fallisce**. Riproduzione: `stockLevel([buy("a"), reversal("r1","a"), reversal("r2","a")], spec)` → `{ ok:false, error:"already-reversed" }`. Mitigazione provata nel flusso: id dell'annullamento derivato da quello annullato (`nameUuid`), così i due dispositivi scrivono lo stesso record. Resta aperto: o la UI usa sempre id derivati, o il registro tollera i duplicati (test esistente `ledger.test.ts` lo vieta oggi). Stesso discorso per lo spunta acquisto (id derivato da alimento+giorno+versione della lista, altrimenti due dispositivi comprano due volte).
- **D5 Nessuna scrittura atomica di più record.** Log del pasto e movimenti di consumo sono record diversi scritti uno alla volta con `putRecord`; un'interruzione in mezzo lascia il piano «mangiato» e la scorta non scalata. Il flusso lo recupera con una riconciliazione idempotente (id dei movimenti derivati dal log) ma serve una scrittura a batch (`store.write` ce l'ha, `putRecord` no) o la riconciliazione all'avvio.

# Osservazioni (non difetti)
- Manca nel dominio: `stockSpec(food)` (da Food a `FoodStockSpec`: pezzo, altrimenti confezione), `fulfilled` da `meal_log` e «da voce del log a movimenti di consumo». Sono incollati in `test-support/v05-flow.ts`; la UI li riscriverebbe: meglio portarli nel dominio (logica unica).
- `toPlannedConsumption(..., fulfilled)` accetta un solo id per voce del piano ma una ricetta produce più movimenti: il flusso passa l'id della voce del log (il tipo dice «movimento»).
- `targetDeltas` dà `status:"ok"` con `amount > 0` dentro la tolleranza (710 kcal contro max 700 e 5%: ok, +10): la UI deve decidere se mostrarlo.
- `mergeRemote` e `icuToRecords`: l'id `intervals:<id>` è ri-identificato con UUID v5 (già annotato in r9-icu-read).
- `off_cache` non è nel flusso (non sincronizzata, vedi v05-off-pure).

# Cosa manca
Nessuna UI, scanner, rete reale; nessuna formula di energia/NEAT (quindi il «doppio conteggio» è verificato solo come scope dei passi, eco, fusione sessioni e priorità del peso); nessun test di concorrenza reale tra due dispositivi online; extra non alimentari della spesa (`dueExtras`) non entrano nel flusso (manca il ponte, D2).

Nota 2026-10-28 (integrazione): D2 è chiuso per attività e passi (collezioni `activities` e `daily_steps`, claim r9-activity-bridges); restano aperti i ponti per prezzi e per gli extra non alimentari della spesa, e D3, D4, D5 per la principale (conversioni multiple per alimento, id derivati per acquisto/annullamento, scrittura a batch).

Nota 2026-10-28 (secondaria): D3 corretto (`FoodStockSpec.conversions` è una lista; `convertForSpec` usa la prima che combacia; test con uova pezzo 60 g + confezione 360 g) e D4 corretto (`stockLevel` tollera due annullamenti dello stesso movimento e conta il più antico; `validateLedger` continua a segnalarlo in scrittura). Cambio di API: `conversion?` → `conversions?` in `FoodStockSpec` (nessun altro pacchetto lo usava). Restano D2 (prezzi, extra spesa) e D5.
