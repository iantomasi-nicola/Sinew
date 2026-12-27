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

## Avvio, secondo giro (SNW-1500, SNW-1501, SNW-1181, 24/12/2026)
**Metodo deterministico** (la macchina condivisa aveva load average 20-47 su 4 core, quindi i punteggi Lighthouse locali non sono utilizzabili): traccia CDP del main thread con il **tempo CPU del thread** (`tdur`, non il tempo a muro) per ogni task, su build di produzione, 5 esecuzioni alternate A/B; proxy di TBT = somma dei task di `max(0, 8 × cpu − 50)` ms (4× CPU Lighthouse × ~2 per il runner CI). Il proxy è rumoroso (±100 ms a parità di build) e vale solo come confronto.

Dove va la CPU all'avvio di Oggi (nativa, DB vuoto): react-dom render+commit ~60 ms, primo `Intl` (ICU) 25-35 ms in un solo task, costruzione schemi zod ~20 ms, IndexedDB ~10 ms, router ~15 ms, parse/compile ~90 ms. Task più lunghi: valutazione modulo `main` ~15 ms, valutazione `data-core`+`runtime` ~20 ms, primo render ~20 ms.

Fatto: il primo `render` e gli aggiornamenti che portano i dati (`DataProvider`, `useCollection`) sono ora **transizioni** (`startTransition`): React lavora a fette di ~5 ms e cede il thread, invece di un unico task. Task massimo 21 → 13-19 ms; proxy TBT mediana 224-301 → 198-223 (stessa sessione, A/B alternati). Smoke, Oggi e design-audit-shell e2e verdi; budget JS 109,5 KB.

Provato e scartato: `react-dom` come entry separata (nessun guadagno: la valutazione di react-dom è trascurabile, i 15 ms del task `main` sono router + codice app; costa +3 KB nel budget perché si perde la compressione condivisa). Togliere `ALL_DOMAIN_COLLECTION_SCHEMAS` dal runtime non riduce `data-core` (242 KB invariato): il gruppo `data-core` raccoglie ogni modulo condiviso da 3+ chunk anche se Oggi non lo usa, e senza gruppo le richieste all'avvio salgono da 56 a 83 (HTTP/1.1 nell'audit). Lazy loading per ridurre il budget: il set iniziale contato è solo react-dom + react-router + shell, non c'è nulla da rendere lazy senza toccare le librerie.

Non raggiunto: punteggio mediano >= 0,87 non verificabile su macchina quieta. Prossimi passi in backlog: SNW-2701 (data-core a gruppi + registro schemi lazy), SNW-2702 (zod/mini), SNW-2703 (ICU e budget).

## Avvio, terzo giro (SNW-2701, SNW-2703, 24/12/2026)
**Metodo**: stesso Lighthouse di `pnpm --filter @sinew/pwa-audit lighthouse` (13.5, mobile simulato, solo prestazioni, un Chrome nuovo per giro), build **alternate** A/B nella stessa sessione, mediana. La macchina è condivisa: ogni giro parte solo se nell'ultimo secondo la CPU è libera almeno all'85%. La build di partenza dà 0,80-0,82, vicino al valore visto in CI (0,81-0,84): le condizioni sono confrontabili. Con la macchina carica la stessa build di partenza scende a 0,55-0,63: quei giri non si usano.

| Build (mediana di 5, alternate) | Perf | FCP | LCP | TBT | CLS |
|---|---|---|---|---|---|
| Prima (f724c99) | **0,82** (4 giri validi: 0,79-0,83) | 1212 ms | 4420 ms | 188 ms | 0,003 |
| Dopo | **0,93** (0,90-0,93) | 1207 ms | 3041 ms | 148 ms | 0,006 |

Il comando della CI (`pnpm --filter @sinew/pwa-audit lighthouse`, mediana di 5) sulla stessa macchina: prima **0,81**, dopo **0,92** (0,91-0,94), LCP 4429 → 2972 ms, accessibilità 1,00. Un'altra serie alternata di 7 giri dà 0,91 (0,88-0,93) per la build nuova. Contributo di ogni passo (giro separato, mediana di 5, CPU libera all'80%): prima 0,78, solo router 0,84, router + accorpamento 0,86.

| Prima visita | Prima | Dopo |
|---|---|---|
| Budget JS (shell) | 109,8 KB gzip | **90,3 KB** (limite 110) |
| Script fino a Oggi | 52 file, 268,5 KB gzip | **6 file, 239,4 KB** |
| Precache del service worker | 183 voci, 2603 KB | 131 voci, 2530 KB |

Cosa pesava davvero, e cosa è cambiato:
- **Il «data router» di react-router** (loader, action, fetcher, idratazione: funzioni mai usate) era circa un sesto del budget. Ora il router è quello dichiarativo (`BrowserRouter` + `useRoutes`); le schermate sono elementi caricati a richiesta (`shell/screen.tsx`) dentro un solo confine d'errore. Una schermata il cui download è fallito viene richiesta di nuovo alla visita successiva. Il messaggio d'errore si scarica dopo il caricamento, non più prima di Oggi.
- **Le richieste, più dei byte**: i circa 50 file piccoli di Oggi, sei alla volta su HTTP/1.1 con 150 ms di latenza, costavano oltre un secondo di LCP. `build/chunks.ts` li raccoglie in `main` (shell), `data-core`, `ui` e `start` (Oggi, archivio, parti tardive della shell). Gli insiemi si calcolano dal grafo dei moduli, non da un elenco scritto a mano. In staging (HTTP/2 o 3) il guadagno sarà minore: non misurato.
- **Il budget controlla anche la prima visita**: al massimo 10 script e 220 KB gzip (240 prima di SNW-5001, 260 prima di SNW-5000) (`scripts/budget.mjs`); sulla build di prima fallisce.
- **La prima schermata arriva come transizione** (`AppShell`): dopo un fallback di `Suspense` React trattiene il contenuto fino a 300 ms.

Attenzione per chi tocca i gruppi: i file della prima visita si scaricano in parallelo e l'ordine di esecuzione non è garantito, quindi la regola «niente eval» di zod (`security/zod-policy.ts`) sta nello script di avvio di `index.html`, prima di tutto (con un test). L'aiutante di Vite per `import()` deve stare con lo script di avvio (gruppo `boot`). Se finisce in `main`, l'HTML precarica tutta la shell prima del primo disegno.

Resta:
- `data-core` (73,7 KB gzip) è ancora scaricato e valutato per intero, compresi gli schemi di raccolte che Oggi non usa (SNW-2701).
- Il codice JSON Schema di zod è ancora nel percorso di avvio (SNW-2702).
- La prima chiamata a `Intl` non è stata toccata (SNW-2703).
- I testi di Piano, dati e intervals.icu si caricano interi e in due lingue per poche frasi di Oggi: circa 25 KB gzip nei sorgenti (SNW-2704). **Valutato il 25/12/2026 e non fatto**: Oggi usa 36 chiavi di Piano e 36 di intervals.icu; il caricamento per lingua toglierebbe al massimo ~9 KB gzip su 245 (seconda lingua di Piano ~6,4 KB + intervals.icu ~2,8 KB) ma aggiunge una richiesta sul percorso critico e Suspense in `useCatalog`; la separazione per funzione (~15 KB) tocca centinaia di chiamate di `format.t`. Il guadagno non giustifica il rischio ora: resta in backlog legato alla riscrittura di `mealplan/format.ts`.

## Prima visita 258,1 → 230,6 KB gzip (SNW-5000)

Misurato con `scripts/budget.mjs` (6 script): ogni funzione nuova rischiava di superare il limite di 260 KB.

- **Cataloghi i18n in due parti.** `features/{mealplan,icu,supplements}/messages-core.ts` e `i18n/data-messages-core.ts` contengono solo i testi che Oggi e la shell usano (`MEALPLAN_CORE`, `ICU_CORE`, `SUPPLEMENT_CORE`, `DATA_CORE`); `messages.ts` li riprende con uno spread e aggiunge il resto, quindi ogni testo ha una sola fonte. Le schermate lazy continuano a usare il catalogo intero. `useMealFormat(catalogo)` e `useFormat(catalogo)` (icu) prendono il catalogo da leggere: Oggi passa quello corto. Un testo nuovo va in `messages.ts`; va in `*-core` solo se serve a Oggi o alla shell (il tipo lo impone: una chiave mancante non compila).
- **Export del backup al tocco**: `BackupReminder` carica `data/backup-actions` (e con esso l'archivio delle foto) con `import()` quando si preme «Esporta», non all'avvio.
- **Guardia**: `apps/web/src/startup.test.ts` segue gli import statici da `START` e `main.tsx` e fallisce se entrano funzioni non previste, un catalogo intero o l'export del backup. Il limite di `budget.mjs` scende a 240 KB.
- Il service worker precachea comunque tutti i chunk (offline invariato).
- Non fatto (SNW-5001): `data-core` (85 KB) porta tutti gli schemi di dominio perché `runtime.ts` carica `APP_COLLECTION_SCHEMAS`; lo store li usa in modo sincrono, quindi un registro a richiesta chiede validazione asincrona. `zod/mini` non basta da solo: `toJSONSchema` sta in zod classic.

## Lighthouse di Oggi sotto 0,85 (SNW-5500, 25/12/2026)
Sintomo: in CI performance mediana 0,81 (5 run, 0,78-0,86) contro il minimo 0,85. Misura locale con lo stesso comando e preset di `tools/pwa-audit` (5 run alternate A/B, stessa sessione, macchina meno carica): HEAD 173cea0 **0,82** (0,73-0,84; CLS 0,073, TBT 363 ms, LCP 3,6 s), dopo il fix **0,91** (0,87-0,94; CLS 0,000, TBT 116 ms, LCP 3,0 s). Un secondo A/B a load average 10-15 ha dato 0,69 / 0,69 / 0,73 (base 5b0ffd0 / HEAD / fix): con altri processi sulla macchina il TBT oscilla da 100 a 4 000 ms, quindi i numeri assoluti di Lighthouse locali valgono solo nella finestra quieta; le cause sotto sono misurate in modo deterministico.

Cause trovate (nessuna era dovuta ai byte: la prima visita pesa 230,9 KB, meno dei 272 KB di prima di ui-review-3):
1. **Layout shift 0,073** (peso 25% del punteggio; il documento di SNW-1161 dichiarava 0,003-0,010). Misura ripetibile: CPU 4x + 4G lento (CDP), shift a 3,9 s: il segnaposto di Pasti era stato portato a 20 rem (2c6457c, per il caso con dati) ma lo stato vuoto, quello che Lighthouse carica, è 14 rem: Pasti si accorciava di 96 px (0,053); Allenamento passava da 188 a 240 px (0,014); la barra in alto spostava i bottoni quando arrivava la pillola di sync e il bottone di aggiornamento (0,006). Un segnaposto non può conoscere l'altezza: ora prende **l'ultima altezza vista su questo dispositivo** (`features/today/reserved.ts`, localStorage letto con Zod) e, alla prima visita, quella dello stato vuoto. Pasti riserva l'intera colonna (pasti, prossimo pasto, ricorrenti). Barra: spazio riservato per pillola e bottone. CLS 0,073 → 0,0002 (telefono), 0,0014 (tablet), 0,0007 (desktop). L'altezza di prima visita dei segnaposto di Allenamento e Peso dipende dalla larghezza (misurata a 390, 600, 820, 1100 e 1440 px) ed è in `Today.module.css` con tre fasce (telefono, tablet 600-1099, desktop da 1100); `reserved.ts` ricorda solo l'altezza vista.
2. **Il service worker partiva alla valutazione del chunk `start`**: `BackupReminder` → `useBackup` importa `pwa/browser`, che registrava il worker all'import; il worker scarica tutta l'app (191 file, 3,1 MB) mentre la pagina sta ancora disegnando. Ora `updateStore.start()` registra una volta sola e solo quando è chiamato (dopo `AFTER_FIRST_SCREEN_MS` = 2 s dal load, da `UpdateControl` e da `main.tsx`); `pwa/UpdateControl` esce da `START` (test in `startup.test.ts`).
3. **Sync intervals.icu, foto e promemoria** partivano appena pronto il livello dati, cioè prima del primo contenuto (circa un quinto dei file caricati prima dell'LCP). Ora partono 2 s dopo (`startBackground`); la guardia degli host AI resta immediata.
Provato e scartato: scaricare in parallelo i chunk lazy di Allenamento e peso rapido (partenza a modulo valutato): li sposta **prima** dell'LCP e l'LCP simulato sale di 150-200 ms (due A/B su due); la cascata dopo i dati è meglio per il punteggio.

Guardie nuove: `src/features/today/reserved.test.ts`, `src/data/background.test.ts`, `src/pwa/update.test.tsx` (nessuna registrazione senza `start()`), `src/startup.test.ts` (niente UpdateControl nella prima visita), e2e `today-first-visit-shift.spec.ts` (CLS di Oggi con CPU 4x e 4G, prima visita vuota < 0,01, seconda con dati < 0,02, con l'elenco di cosa si è mosso).
Backlog: SNW-5501 (vuoto di 60 px sotto la scheda Alimentazione vuota), SNW-5503 (precache del worker a 2 s: verificare la prima visita offline su dispositivo reale).

## Schemi dei record a richiesta (SNW-5001, 25/12/2026)
- **Misura**: prima visita 6 script, 232,0 KB gzip → 5 script, 212,8 KB (-19,2 KB). Limite del budget 240 → 220 KB.
- **Cosa pesava**: non gli schemi in sé, ma due «ganci»: `training-records.ts` aggregava tutti gli schemi di dominio (e Today importa `plannedWorkoutToData` da lì) e `local-collections.ts` importava le costanti di collezione dai moduli degli schemi. Le chiamate `z.object(...)` a livello di modulo non si possono eliminare dal bundler: bastava toccare un modulo per portarsi dietro tutti. Ora l'aggregato sta in `app-schemas.ts` e i nomi delle collezioni locali in `local-names.ts`.
- **Regola mantenuta («ogni dato che entra passa da Zod»)**: `createLazySchemas` (packages/data) espone la mappa degli schemi che **lancia `SchemasNotLoadedError`** se letta prima del caricamento (mai «collezione libera»); `putRecord`, `putRecords`, `ingestRemote`, `recoverQuarantined`, l'ispezione/import/ripristino dei backup e il pull del collegamento attendono `ensureSchemas(ctx)` prima di validare. `checkRecord` non mette in quarantena un errore di schema non caricato (sarebbe perdere dati buoni): lo rilancia. Lo chunk `app-schemas` si scarica al primo scrivere/sincronizzare/importare.
- **Resta**: zod classic porta `toJSONSchema` (~5 KB gzip, SNW-6300); script/liveworkout/intervalsicu arrivano col barrel del dominio (SNW-6301).

## Prima visita, terzo giro (SNW-6301, SNW-6300, 25/12/2026)
Prima visita **213,5 → 202,3 KB gzip** (5 script), limite del budget **220 → 208 KB** (~3% sopra il valore misurato). Causa trovata con le source map del chunk `start`: non il barrel di `@sinew/domain` (il tree-shaking funziona) ma tre legami statici che tenevano nel primo download il codice della sessione live e della traduzione intervals.icu:
- Oggi leggeva i nomi delle collection da `features/icu/sync.ts` (che importa `icuToRecords` e `fromIntervals`) e `useIcu` importava `runIcuSync`: ora le costanti sono in `icu/collections.ts` e la lettura è un `import()` dinamico alla pressione di «Sincronizza».
- `data/training-records.ts` conteneva anche `workout_sessions` (`createWorkoutSession` e l'intero `liveworkout.ts`): ora è `data/workout-session-records.ts`, registrato in `app-schemas` (quindi nel chunk a richiesta).
- `createDailySteps` viveva in `intervalsicu.ts` (40 KB) ma serve a `activity-records`: ora è `domain/dailysteps.ts`.
Sottopercorsi di dominio (export map + eccezione lint per i soli due): `@sinew/domain/live-workout` e `@sinew/domain/intervals-icu` portano i **valori**; i **tipi** restano nel barrel (non hanno costo a runtime). Le schermate e i moduli dati che li usano li importano da lì; non c'è logica duplicata.
**zod/mini**: non migrato. `toJSONSchema` non è usato dal codice, ma in zod classic resta nel bundle (~5 KB gzip, stima di SNW-5001): non supera la soglia di 5 KB e richiederebbe di riscrivere gli schemi (`.optional()`, `.extend()` ecc. non esistono in mini). Registrato in SNW-6300.


## Velocità con dati ricchi: liste, ricerca, Dispensa/Spesa (SNW-7500..7502, 26/12/2026)
**Metodo.** `tools/e2e/tests/perf-measure.spec.ts` (spenta di default: `E2E_PERF=1 E2E_CPU=1 E2E_PORT=60xx pnpm --filter @sinew/e2e test perf-measure --trace off --project=phone --workers=1`) importa dal Ripristino una cucina sintetica (`support/perf-backup.ts`: **5 000 alimenti, 400 ricette, 600 giacenze, 56 pasti**, nessun orologio né casualità) e per ogni schermata apre l'URL da zero, misura il tempo al primo contenuto utile (osservatore di mutazioni), i long task (somma e massimo), i nodi DOM e l'heap; poi digita «pasta integrale» nel campo di Alimenti e misura il tempo tra l'ultimo tasto e il conteggio finale dei risultati. **Condizione della misura: Chromium di Playwright (phone 390), CPU non rallentata, macchina condivisa con load average 30-75 per altri agenti (OOM in corso)**: i millisecondi assoluti sono gonfiati e valgono solo nel confronto *prima/dopo nella stessa sessione*; i **nodi DOM** e i **conteggi di letture** non dipendono dal carico e sono la prova (e i test sotto).
Prima = 62d420d, dopo = questo ramo (stessa spec, stesse porte, build di produzione, una dopo l'altra).

| Schermata (5 000 alimenti) | Primo contenuto utile | Long task totale | Long task max | Nodi DOM |
|---|---|---|---|---|
| Alimenti, prima → dopo | 1 498 → 450 ms | 20 282 → 1 488 ms | 7 895 → 357 ms | **122 965 → 2 230** |
| Ricette | 2 813 → 441 ms | 8 022 → 1 917 ms | 1 849 → 520 ms | 132 107 → 3 321 |
| Dispensa | 2 605 → 350 ms | **33 232 → 1 576 ms** | 7 568 → 394 ms | 140 034 → 4 969 |
| Spesa | 1 704 → 336 ms | 2 450 → 2 220 ms | 128 → 368 ms | (cumulativi nella stessa pagina) |
| Piano | 1 394 → 461 ms | 2 940 → 1 716 ms | 103 → 189 ms | |
| Oggi (invariata) | 1 355 → 532 ms | 551 → 203 ms | 104 → 153 ms | 639 → 622 |
| Ricerca «pasta integrale» (prima: prima misura, load 57) | tasti persi, righe invariate (4 852) → **16 risultati, 7 ms dopo l'ultimo tasto** | evento più lento 728 → 160 ms | | 4 852 righe → 16 |

(Oggi non è stata toccata: la differenza è rumore di carico, a conferma del confronto. Spesa e Piano non sono cambiate nell'interfaccia: Spesa usa `computeKitchen`, ora a lettura unica, ma il suo costo qui è dominato dalla lettura dei 9 insiemi di dati; il Piano non è toccato.)

Cosa si è trovato e cambiato (comportamento invariato, salvo il bug sotto):
1. **Le liste disegnavano tutte le righe.** 5 000 alimenti = 123 000 nodi DOM e un blocco di 7,9 s. `WindowedList` (`packages/ui`) disegna le prime 60 righe e ne aggiunge altre quando la fine si avvicina (IntersectionObserver, 600 px di anticipo) o col pulsante «Mostra altri n» (tastiera e screen reader), e riparte dall'alto quando cambiano ricerca, filtro o ordine. La funzione che disegna la riga è chiamata solo per le righe nella finestra. Usata da Alimenti, Ricette, Dispensa. In più `content-visibility: auto` + `contain-intrinsic-block-size` sulle righe di `List` (le righe fuori schermo non si impaginano né si dipingono). Test: `components/windowed.test.tsx` (5 000 righe → 60 chiamate al disegno, non 5 000), `foods.test.tsx` (150 alimenti: 60, «Mostra altri 90», 120; la ricerca trova anche le righe non ancora disegnate).
2. **Ricerca Alimenti.** A ogni tasto si rileggevano con Zod tutti i record (`readFoods`), si normalizzavano due volte i nomi di tutti gli alimenti e si ordinava con `localeCompare` (un `Intl.Collator` nuovo a ogni confronto). Ora: letture memoizzate sull'identità dei record, indice per elenco e lingua (`lib/search.ts`: nomi normalizzati e ordinamento una volta sola; un tasto confronta solo stringhe già pronte, senza ordinare), `useDeferredValue` sul testo (il campo risponde subito, l'elenco segue), `Intl.Collator` unico anche per le ricette. Test: stesso elenco della versione senza indice per 8 query × 2 ordini × 2 lingue, e **conteggio: 0 letture dei nomi dopo la costruzione dell'indice** su 2 000 alimenti e 6 tasti (non dipende dalla macchina).
3. **Bug trovato misurando: il campo perdeva i tasti.** Con l'indirizzo (`?q=`) che risponde in ritardo e con un testo vecchio, il campo tornava indietro: «pasta integrale» diventava «airale» (era la causa del «mi muovo e non vedo i risultati»). Ora `useTypedQuery` tiene il testo suo, scrive l'indirizzo in una transizione e non prende come novità la risposta a ciò che ha scritto lui. Test rosso→verde: `lib/use-typed.test.tsx`.
4. **Dispensa e Spesa (`computeKitchen`): O(alimenti × movimenti).** Per ogni alimento controllava tre volte l'intero registro (`stockLevel`, `stockLots`, `projectFood`). Ora il registro si controlla e si divide per alimento **una volta** (`indexLedger`) e il piano si divide una volta (`splitPlan`); ogni alimento legge solo i suoi movimenti e conserva il suo errore. Test (`kitchen.test.ts`): 3 000 alimenti × 400 movimenti, **letture di `foodId` 4 800 400 → meno di 4 800** (rosso sulla base: 5,1 s, verde ora). Nuove esportazioni **additive** del dominio (nessuna API cambiata): `indexLedger`, `stockLevelIndexed`, `stockLotsIndexed`, `splitPlan`, `projectIndexed`, tipo `LedgerIndex`; `projectEach` e `stockLots` ora le usano (una sola implementazione, i test di scala confrontano ancora con `projectFood`). Chiude il punto 1 di «Cosa resta» più su.

| Budget prima visita | Prima | Dopo |
|---|---|---|
| 5 script, KB gzip | 203,6 | 203,9 (+0,3: `WindowedList` non è nel percorso di Oggi, i 0,3 KB sono il CSS e la condivisione dei chunk) |
Il limite resta 208 KB (3% sopra 203,9): non è sceso, quindi non si abbassa. `startup.test.ts` verde (nessuna funzione nuova nella prima visita).

### LCP di Oggi e font (misurato, non cambiato)
Con la macchina a load 30-75 **Lighthouse non è attendibile** (la sezione sopra ha già mostrato 0,55-0,63 per la stessa build), quindi non si dichiara un nuovo punteggio: restano 0,91-0,93 locali e 0,83 in CI della sezione SNW-5500. Si è invece misurato **quale elemento è l'LCP** (osservatore `largest-contentful-paint`, phone 390, DB vuoto, build di produzione): `P` del testo del riquadro vuoto di Oggi («Plan your meals: here you will see kcal…»), a 1 128 ms senza throttle, dopo `SPAN` «Sinew» (schermata di avvio, 300 ms) e `H1` (1 000 ms). L'LCP dipende quindi dalla catena `main → start → dati → render` (già ottimizzata nei giri precedenti), non da immagini né da font.
**Font** (richiesta della principale, ramo `ai/design/premium`: latino da 34 a 60 KB): `font-display: swap`, un solo file latino scaricato su Oggi (il latin-ext solo se serve), nessun preload. Il testo dell'LCP si dipinge subito col carattere di riserva, quindi il font **non è sul percorso critico dell'LCP**; pesa solo come banda in competizione con i chunk di avvio su rete lenta. Raccomandazioni, da misurare con load <8 prima di farle: (a) **non** precaricare il file (un `modulepreload` ha già peggiorato l'FCP di 0,6 s in SNW-1161); (b) se i 60 KB si confermano, ridurre il sottoinsieme ai glifi usati e limitare l'asse larghezza (`wdth`) alle sole istanze che servono, e tenere i pesi usati; (c) il font non entra nel budget degli script, ma il service worker lo precachea (3 250 KB totali). Registrato in SNW-7504.

### Service worker (SNW-5503): deciso di non cambiare senza misura
Il worker si registra 2 s dopo il load (`AFTER_FIRST_SCREEN_MS`) e scarica 234 file / 3 250 KB. Il download e il precaching girano nel thread del worker, non nel thread principale: sul CPU a freddo della pagina l'effetto atteso è nullo e quello sulla rete è di competizione con i chunk lazy aperti nei primi secondi. Con il carico di questa sessione non si può separare l'uno dall'altro, e il test e2e «works offline once the service worker has taken control» (verde) dipende dai 2 s: non si sposta il momento «a sentimento». Resta in SNW-7503 con il piano di misura (tracce CDP del thread principale con e senza worker, a load <8; scelta tra «idle dopo 2 s» e precache dei soli chunk probabili).

### Non fatto (registrato)
- Apertura di Alimenti con 5 000 record: 357 ms di long task massimo per la lettura Zod all'apertura (non più a ogni tasto). Prossimo passo: Web Worker o lettura per finestra (SNW-7505).
- `zod/mini`: non si fa (stima ~5 KB gzip, riscrittura di tutti gli schemi: sotto la soglia del compito; SNW-6300).
- Scorrimento fluido di liste lunghe e memoria sul Pixel 9a / iPad: non misurati (non ho i dispositivi); l'heap dopo l'apertura passa da 74-118 MB a 29-57 MB sul Chromium desktop.

## Prima visita 207,4 → 198,4 KB gzip (SNW-7806, 27/12/2026)
Metodo: `pnpm build` + `pnpm --filter @sinew/web budget`, più il peso gzip per modulo ricavato dalle sourcemap. Stessa macchina, stesso albero.

| Build | Prima visita (KB gzip) |
|---|---|
| `eb62b5f` (ramo principale, primo confronto) | 203,6 |
| `25f1a5a` (ramo principale dopo diario, recap e scheda peso) | 207,3 |
| `25f1a5a` + design premium | 207,4 (il design pesa **+0,1**; CSS critico 2,5 → 2,8) |
| + chunk `ui-more` | **198,4** (−9,0; 5 script, invariati) |
| unito a `19177d3` (che da solo dà 208,1 in CI) | **199,1** |

**Causa**: `ui` conteneva ogni componente condiviso da tre schermate o più, quindi alla prima visita di Oggi arrivavano anche grafici, campo data, striscia dei giorni, campo quantità e revisione delle proposte, che Oggi non disegna. Ora stanno in `ui-more`, caricato con la prima schermata che ne usa uno.
**Due condizioni** perché funzioni: i moduli di `packages/ui` sono dichiarati senza effetti collaterali (`moduleSideEffects`, solo `.ts`/`.tsx`: i fogli di stile no), altrimenti l'indice del pacchetto li richiama tutti; `ui-more` non si porta dietro le proprie dipendenze (`includeDependenciesRecursively: false`), altrimenti ruba al primo avvio i moduli del dominio su giorni e quantità.
**Costo**: una richiesta in più alla prima apertura di una schermata con quei componenti (8 KB gzip di JS + 3 di CSS), nulla col service worker installato. Il limite resta 208: ci sono lotti in arrivo.

## Due anni di dati (SNW-2106, 27/12/2026, ai/lot/l9-data)
Misura con il fixture sintetico di due anni (730 giorni, 10 404 record pianificati) su `fake-indexeddb` (non è un browser: solo ordine di grandezza), CPU del processo, macchina con load average ~18: pianificazione 725 ms; lettura `plan_items` (4 207 righe) ~170 ms, `meal_log` (3 491) ~120 ms, `weigh_ins` (483) ~23 ms, tutti i record (20 808) ~150 ms; applicazione dell'import ~41 s (dominata dalla scrittura in fake-indexeddb). Nessuna lettura isola un collo di bottiglia che giustifichi un indice per giorno senza misure su Pixel 9a/iPad Air 4: nessuna modifica. Da fare dopo la 2.0: stessa misura in un browser vero e, solo se confermata, lettura per finestra di date.
