# PERFORMANCE — audit di scala (V0.5, notte del 28/10/2026)

Obiettivo: l'app deve restare fluida dopo **anni** di uso. Dati sintetici deterministici (nessun dato reale): 5 anni ≈ 1 800 giorni di piano (9 000 voci), 15 000 movimenti di magazzino, 5 000 voci di log, 2 000 alimenti, 400 ricette, 1 800 pesate (33 200 record in totale nello store).

## Come si misura
- Generatore: `packages/domain/src/test-support/scale-world.ts` (`scaleWorld()`, flusso xorshift dal seed, nessun orologio né `Math`) e `packages/data/src/test-support/scale-records.ts` (gli stessi dati come record dello store, più un backup legacy grande).
- Suite: `packages/domain/src/scale.test.ts` e `packages/data/src/scale.test.ts`, eseguite con i test normali. Limiti **larghi** (circa 10× o più del valore misurato su laptop) per non essere instabili; dove possibile **conteggi esatti**: letture sugli array grandi (Proxy contatore) nel dominio, chiamate allo store nei dati. Le funzioni ottimizzate sono confrontate con la via lenta (`projectFood` cibo per cibo, `adherence`/`dayTotals` giorno per giorno).
- I tempi sotto sono indicativi (Node, una macchina di sviluppo, un'esecuzione): contano gli ordini di grandezza, non i millisecondi.

## Misurato e corretto (comportamento, errori e API pubbliche invariati)
| Funzione (scenario) | Prima | Dopo | Causa |
|---|---|---|---|
| `shoppingNeeds` (2 000 alimenti × 15 000 movimenti, settimana) | ~4,4 s | ~35 ms | `projectFood` per ogni cibo rileggeva e ricontrollava tutto il registro (`checkLedger` + filtro) e tutto il piano: O(cibi × movimenti). Ora registro e piano si indicizzano **una volta** per cibo (`indexLedger`, `projectEach`). |
| `autoPlan` (pantry attivo, 1 giorno / 1 pasto) | ~4,0 s (una settimana: oltre 100 s) | ~46 ms (settimana intera, 3 pasti: ~450 ms) | `pantryShare` chiamava `projectFood` per ogni alimento della dispensa a **ogni pasto di ogni giorno**. Ora il registro è indicizzato una volta per esecuzione e la proiezione è `projectEach`. |
| `dietReport` (5 anni) | ~790 ms | ~120 ms | Per ogni giorno con log filtrava più volte l'intero log e l'intero piano e ricostruiva l'insieme dei collegamenti (`plannedItemId`) sull'intero log. Ora raggruppa per giorno una volta sola. |
| `intakeSeries` (5 anni) | ~110 ms | ~45 ms | Stesso filtro per giorno sull'intero log. |
| `projectFood` (finestra lunga) | cresceva con i giorni della finestra | cresce con i giorni **con qualcosa di pianificato** | Scorreva ogni giorno della finestra con `addDays`; ora ordina solo i giorni presenti. |

## Misurato, nessun problema (lineare, sotto i 100 ms salvo dove indicato)
`buildShoppingList` ~3 ms · `dayTotals`/`weekTotals` ~1–2 ms · `weightSeries` ~1 ms · `movingAverage` (finestra 7 / 365) ~1 / ~3 ms · `habitFrequencies` ~6 ms · `habitsForSlot` ~3 ms · `spendBy` (tutti i raggruppamenti) 9–17 ms · `observedPrices` ~8 ms.
Dati (store in memoria, 33 200 record): `ingestRemote` 5 000 righe ~120 ms (una sola chiamata a `applyRemote` e una a `quarantine`, idempotente ~35 ms) · `exportBackup` ~390 ms (10,9 MB di testo) · `restoreBackup`/`importBackup` ~550 ms · lettura + parsing di sei collezioni (all'avvio) ~165 ms · `planLegacyImport` su 2 000 alimenti / 400 ricette / 1 800 giorni ~700 ms, lineare (raddoppiando i dati raddoppia il tempo; 18 700 record pianificati).
IndexedDB (solo con `fake-indexeddb`, **non** è un browser: valori solo di ordine di grandezza): `restoreBackup` di 33 200 record ~3,5 s, `list` di 15 000 movimenti ~0,5 s, `allRecords` ~0,14 s. Da misurare su Pixel 9a e iPad Air 4 prima di fidarsi.

## Cosa resta (non corretto perché non misurato come problema, o fuori dal mio perimetro)
1. **`stockLevel` singolo ≈ 9 ms su 15 000 movimenti** (controllo di validità del registro + indice a ogni chiamata). Va bene per un cibo; una schermata che lo chiama per **ogni** alimento (dispensa con 2 000 voci) costerebbe ~18 s. Serve un'API a lotto: `indexLedger` + `stockLevelIndexed` esistono già in `ledger.ts` ma **non sono esportate da `@sinew/domain`** (cambio di API: da approvare dalla principale). Alternativa: la UI chiama `shoppingNeeds`/`projectEach` o calcola lo stock una volta per render e lo passa ai componenti.
2. **Lettura completa all'avvio**: `openIndexedDbStore.list`/`allRecords` caricano intere collezioni in memoria (≈ 33 000 oggetti dopo 5 anni, circa 11 MB di JSON) e le schermate le filtrano per giorno in JavaScript. Funziona oggi (~0,2–0,5 s misurati), cresce linearmente con gli anni.
3. **`dayTotals`, `weekTotals`, `logDayTotals`, `adherence`, `toPlannedConsumption`** filtrano l'intero array passato a ogni chiamata (O(voci), ~1 ms su 9 000): ottimi per una chiamata, ma 30 chiamate per render su dati grandi sommano decine di ms. La UI deve passare **la finestra** di voci che serve (la settimana), non tutta la storia.
4. `autoPlan`: `plan.remove`/`replace` sono O(voci) per elemento tolto/cambiato (modalità `replace` su settimane molto dense), `varietyOk` ricalcola per ogni candidato (300 candidati ≈ 0,4 s a settimana; con 2 000 candidati reali ci si aspetta ~6× di più). Non misurato come problema oltre i limiti.
5. `movingAverage` è O(punti × finestra) per tenere identica la somma in virgola mobile; con finestra 365 su 1 800 punti ~3 ms. `habitsForSlot` copia l'array per ogni voce di un gruppo (quadratico per gruppo, irrilevante con gruppi < 1 000).
6. Memoria (heap) e tempo di render React **non** misurati qui: questo audit riguarda solo le funzioni pure e lo store.

## Raccomandazioni alla principale
- **Caricare per finestra di date**: i record con una data (piano, log, movimenti, pesate) hanno già `day` nei dati; aggiungere all'indice IndexedDB un indice per (collezione, giorno) o chiavi con prefisso di mese permetterebbe di leggere solo settimana/mese visibili. La storia lunga serve solo ai report (dieta, spesa, progressi), che possono caricarla a richiesta.
- **Web Worker** per `autoPlan`, `dietReport`/`intakeSeries` sul periodo lungo, `planLegacyImport`, `exportBackup`/`restoreBackup` e il parsing dei backup grandi: sono funzioni pure e già deterministiche, quindi trasferibili senza cambiare il dominio (serve solo un adattatore in `apps/web`).
- Esportare `indexLedger`/`stockLevelIndexed` (o un `stockLevels(movements, specs, asOf)`) per le liste di dispensa; la UI memoizza per identità dell'array (immutabile) il risultato di indici e proiezioni.
- Tenere i test di scala nella CI: falliscono se tornano i cicli cibo × movimenti o giorno × log.

## Avvio e Lighthouse (SNW-1161, 24/12/2026)
Misura: `pnpm --filter @sinew/pwa-audit lighthouse` (build di produzione, mediana di 5, preset mobile simulato 4G lento, CPU 4x). **Le misure sono sensibili al carico della macchina** (con load average 10-50 per altri processi il TBT triplica): confrontare solo build misurate nella stessa sessione, alternando le esecuzioni.

| Configurazione (macchina quieta) | Perf | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|
| Prima (979ff2e + merge integrazione) | 0,82 | 2864 ms | 3920 ms | 95 ms | 0,052 |
| Dopo (schermata di avvio + boot dopo il primo disegno + import paralleli + riserva di altezza) | 0,81-0,84 | 760-1190 ms | 3900-4100 ms | 200-260 ms | 0,003-0,010 |

Cosa è stato cambiato (comportamento e offline invariati; smoke, Oggi e service worker e2e verdi):
- **Schermata di avvio in HTML** (`index.html` + `.launch` in `base.css`, stili collegati da `styles/global.css`): il primo disegno non aspetta più i 330 KB di JavaScript. FCP reale su rete lenta: dal primo byte di HTML+CSS (2,3 KB gzip) invece che dopo il bundle.
- **Boot dopo il primo disegno** e **import paralleli** di app, Oggi, boundary d'errore e livello dati dallo script di ingresso (prima erano una catena: ingresso, poi app, poi schermata e dati).
- **CLS 0,052 → ~0,005**: i segnaposto di Oggi (Pasti, Allenamento, Peso, Spesa) riservano l'altezza dello stato vuoto (misurata a 412 px) invece di restringersi quando arrivano i dati.
- **Budget onesto**: lo script d'ingresso ora è piccolo, quindi `scripts/budget.mjs` conta ingresso + chunk dell'app + tutto ciò che importano in modo statico (107,2 KB gzip, limite 110; prima 105,6 contando solo l'ingresso).

Cosa **non** ha raggiunto l'obiettivo (mediana >= 0,87): il punteggio resta 0,81-0,84. Con il primo disegno anticipato i compiti di avvio (valutazione di react-dom ~40-58 ms osservati, render ~25 ms, schemi zod ~17 ms) cadono dopo l'FCP e contano nel TBT, e il guadagno su FCP/Speed Index viene compensato. Il vincolo è il costo in byte e CPU del percorso Oggi (react-dom, data-core 71 KB gzip di cui il 78% inutilizzato). Provati e scartati: `modulepreload` dei chunk di avvio nell'HTML (FCP 2,9 → 3,5 s, i preload competono con il CSS), raggruppare i moduli piccoli in un chunk (trascina zod e dominio: 111 KB gzip, TBT 638 ms), `font-display: optional` (nessun effetto). Prossimi passi in backlog: SNW-1181 (schemi per collection lazy, richiede un registro con errore esplicito per collection non caricata, perché oggi `validateRecord` è sincrono e salta le collection senza schema), SNW-1500 e SNW-1501 (misura A/B su runner quieto, chunk react separato).
