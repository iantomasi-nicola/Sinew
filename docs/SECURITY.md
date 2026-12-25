# Sicurezza e privacy di Sinew

Revisione per la 1.0, 24/12/2026 (ramo `ai/beta/security-review`). Descrive da che cosa ci si difende, con quali controlli, come ciascuno è stato verificato e che cosa resta aperto.

## In breve

- I dati stanno sul dispositivo; nel cloud vanno solo dopo l'accesso e il collegamento esplicito, isolati per utente dal database.
- Le chiavi personali (Gemini, USDA, intervals.icu, bilancia S400) restano sul dispositivo: mai in backup, sync o messaggi d'errore.
- La pagina può eseguire solo il proprio codice e parlare solo con i sei indirizzi elencati nella policy.
- Nessuna telemetria, nessun servizio di analisi, nessun codice di terzi caricato da altri siti.

## Che cosa si protegge e da chi

| Bene | Minaccia considerata |
|---|---|
| Record di salute, pasti e allenamento, foto dei progressi | Un altro utente dello stesso cloud; chi ha la chiave pubblica dell'app ma nessun account; codice iniettato nella pagina |
| Chiavi personali | Finire in un backup condiviso, nel cloud, nella cache HTTP, in un errore, in git |
| Integrità dell'archivio | File di backup o risposte dei servizi rovinati o ostili; orologi sbagliati; ripetizioni e scritture concorrenti |
| Disponibilità | Risposte senza fine, file enormi, testi costruiti per bloccare i parser |
| Catena di costruzione | Pacchetti npm compromessi, azioni GitHub sostituite, segreti del CI esposti a passi che non li usano |

**Fuori perimetro:** un dispositivo sbloccato in mano ad altri o con malware; un browser o un'estensione ostili (leggono tutto ciò che legge la pagina); il gestore di Supabase, Cloudflare o Google; la sicurezza interna dei servizi esterni. Da questi non protegge nessun controllo elencato qui: i dati nel browser **non sono cifrati** dall'app, contano il blocco schermo e la cifratura del disco.

## Controlli e stato di verifica

Stato: **test** = provato da un test automatico eseguito; **lettura** = verificato leggendo il codice; **da verificare** = dipende da un servizio reale o da un'impostazione che qui non si può controllare.

### Chiavi e segreti
| Controllo | Dove | Stato |
|---|---|---|
| Le chiavi stanno in una tabella a parte, esclusa da archivio, coda di invio, punti di ripristino e backup | `packages/data/src/store.ts`, contratto degli store | test |
| La chiave viaggia solo verso il suo servizio: nell'header per Gemini e intervals.icu, nell'indirizzo per USDA (così la documenta il servizio), con `no-store` perché l'indirizzo non resti nella cache | `apps/web/src/net/clients.test.ts` | test |
| Nessun errore ripete la chiave, nemmeno se il servizio la cita | come sopra | test |
| Importando da Engine, le chiavi del file non entrano nei record; nelle parti sconosciute il testo dei campi che si chiamano come un segreto è sostituito prima della quarantena | `packages/data/src/secret-names.ts` | test |
| Esportazione delle chiavi cifrata (PBKDF2-SHA256, 600 000 iterazioni, AES-256-GCM, intestazione autenticata) | `packages/data/src/secrets.ts` | test; interfaccia: Impostazioni › Dati › «Chiavi su un file protetto» (`/settings/keys`), frase segreta mai salvata |
| Nel bundle ci sono solo l'indirizzo Supabase e la chiave *publishable*, pubblici per natura | `apps/web/.env` | lettura |

### Pagina e header
| Controllo | Stato |
|---|---|
| CSP senza `unsafe-inline`, `unsafe-eval` né caratteri jolly; `connect-src` contiene esattamente gli host usati dai client | test (`apps/web/src/security/headers.test.ts`) |
| Il progetto Supabase ammesso è **uno solo**, scritto dalla build: prima `*.supabase.co` avrebbe permesso a codice iniettato di spedire i dati a un progetto qualunque | test |
| Script iniettati, gestori inline e host estranei sono fermati nel browser vero; le schermate principali non producono violazioni | test (`tools/e2e/tests/security.spec.ts`) |
| `vite preview` risponde con gli stessi header, quindi tutti gli e2e girano sotto la policy | test |
| `frame-ancestors 'none'`, `X-Frame-Options`, `nosniff`, HSTS, COOP e CORP `same-origin`; fotocamera e Bluetooth solo all'app, microfono, posizione, pagamenti, USB e simili a nessuno | test (presenza); da verificare sull'host pubblicato |
| Nessun HTML costruito da testo (`innerHTML`, `dangerouslySetInnerHTML`, `eval`) | lettura |

Scelte: **COEP non è adottato**, perché bloccherebbe le immagini di Open Food Facts e Sinew non usa funzioni che lo richiedono. `Referrer-Policy` resta `strict-origin-when-cross-origin`: agli altri siti arriva al più l'origine, che serve a chi limita la propria chiave Google per sito.

**Ricetta da link (SNW-169):** il browser non legge altri siti (la policy lo vieta, e così resta): la pagina la scarica la funzione Edge `recipe-import` sul server, con le protezioni descritte in «Funzione `recipe-import`». Senza account, offline o in modalità solo locale l'app lo dice e propone di incollare il testo. `connect-src` **non** si apre al web.

**Host del servizio AI (V2.0):** `_headers` è un file statico uguale per tutti, quindi elenca sempre l'host di Gemini. La pagina lo richiude da sola finché sul dispositivo non c'è una chiave: `src/security/ai-host.ts` aggiunge una seconda policy in un `<meta>` con gli stessi host meno quello (due policy si sommano solo per restringere). Dopo il salvataggio della chiave la pagina riparte, dopo l'eliminazione si richiude subito. Prove: `ai-host.test.ts` e `tools/e2e/tests/assistant.spec.ts`.

**Assistente (V2.0):** parte solo il testo mostrato nell'anteprima, una richiesta per ogni consenso, mai foto; le note del Diario solo se spuntate per quella domanda. La risposta passa da Zod e dal controllo dei numeri (`readAssistantText`): una cifra che non viene dal contesto fa mettere da parte tutta la risposta. L'AI non scrive nell'archivio. Domande e risposte stanno in `assistant_exchanges`, collezione solo locale: mai in coda di sync, nei backup solo se scelto.

**Open Prices (SNW-223):** `connect-src` ammette anche `https://prices.openfoodfacts.org` (lettura pubblica, nessuna chiave). La richiesta parte solo quando si tocca «Cerca su Open Prices» e contiene il solo codice a barre; la risposta passa da uno schema Zod e un prezzo adottato resta «non confermato».

**Notifiche:** locali, spente finché l'utente non le accende; nessun server e nessun segreto. Preferenze solo su questo dispositivo (`localStorage`, fuori da backup e sync). Il file `.ics` può omettere i nomi degli integratori, perché un calendario può essere condiviso.

### Funzione `recipe-import` (SSRF, SNW-169)
Un server che scarica un indirizzo scelto da un utente può essere usato per raggiungere ciò che l'utente non raggiunge (rete interna, metadati del cloud). Controlli in `supabase/functions/` (`_shared/ssrf.ts`, `_shared/safe-fetch.ts`, `recipe-import/handler.ts`):
| Controllo | Stato |
|---|---|
| Solo utenti autenticati: il token è verificato con `auth.getUser` (la chiave anonima e i token scaduti o falsi danno 401, e se il servizio di accesso non risponde si chiude con 503) | test (handler, con finti) |
| Limite per utente: 20 pagine all'ora, contate **prima** di scaricare, in modo atomico nel database (`consume_recipe_import_quota`); se il controllo fallisce si chiude (503), non si apre | test SQL (`60_recipe_import_quota.sql`) e test dell'handler |
| Solo `http`/`https`, niente nome utente o password, solo porte 80/443, niente `localhost`, nomi locali (`.local`, `.internal`, `.lan`…), niente indirizzi numerici in nessuna grafia (`2130706433`, `0x7f.1`, `[::1]`) | test (`ssrf.test.ts`) |
| Il nome si risolve e **ogni** indirizzo ottenuto deve essere pubblico: privati, loopback, link-local (`169.254.169.254`), CGNAT, riservati, multicast; IPv6 incluse le forme che nascondono un IPv4 (mappato, NAT64, 6to4, Teredo), ULA e link-local | test |
| Reindirizzamenti seguiti a mano, al massimo 3, e **ogni salto** è riconvalidato e risolto di nuovo (un reindirizzamento verso un IP privato o un nome che lo risolve è rifiutato) | test |
| Scadenza di 8 s su tutto (anche un corpo che non finisce mai), lettura del corpo limitata a 2 MB con il flusso annullato, solo `text/html`, `application/xhtml+xml`, `text/plain` | test |
| La richiesta al sito non porta cookie né l'identità dell'utente; la risposta è validata con Zod prima di uscire e dal client prima di usarla | test |
| DNS rebinding, mitigazione parziale: dopo la richiesta (e prima di leggere il corpo) il nome è risolto **di nuovo** a ogni salto; se ora punta a un indirizzo vietato la risposta è scartata senza leggerla (`forbidden-host`). Altri indirizzi pubblici sono accettati (le CDN ruotano) | test (`safe-fetch.test.ts`, «DNS rebinding») |
**Limiti dichiarati.** (1) *DNS rebinding, residuo*: l'indirizzo a cui `fetch` si collega davvero non si può leggere né fissare da Deno (Deno non era disponibile in questo ambiente per verificarlo: non risulta un modo documentato di passare un indirizzo già risolto mantenendo nome e certificato). Il ricontrollo chiude il caso «risposte diverse tra controllo e connessione»; resta il DNS ostile che risponde «pubblico» a **entrambe** le domande e «privato» solo alla connessione. Riduce il rischio il fatto che la funzione restituisce **solo** testo di ricetta estratto (non il corpo grezzo) e gira nella rete dei servizi Supabase. Eliminarlo del tutto richiede un proxy in uscita con indirizzo fissato (SNW-5803). (2) Il limite di frequenza è per utente, non per indirizzo IP né per sito di destinazione. (3) Il testo estratto è dato non fidato: va all'AI come dato, mai come istruzione. (4) Nulla di questo è provato contro un progetto Supabase vero (vedi `docs/PRODUCTION.md` §3b).

### Dati in ingresso
| Controllo | Stato |
|---|---|
| Rete, backup, import, bilancia, bozze e stato salvato passano da Zod; una riga non valida va in quarantena e le altre proseguono | test, lettura |
| Le risposte dei servizi si leggono fino a un massimo (Gemini 4 MB, OFF, USDA e pagine web 8 MB, intervals.icu 32 MB) | test |
| File scelti dalla persona: 256 MB per backup e import, 50 MB per una foto | test |
| Il lettore delle pagine di ricette lavora in tempo lineare: le espressioni regolari di prima impiegavano 15 s su 100 KB ostili | test |
| Chiavi come `__proto__` restano dati | test |
| Le foto si ridisegnano prima dell'uso e, all'invio, si tolgono comunque EXIF (posizione), XMP, IPTC e commenti; ciò che non è un WebP/JPEG integro non parte. In arrivo si controllano tipo, peso e impronta | test unitari ed e2e |
| Nessuna foto parte prima della scelta di collegamento, né se nessun record di questo archivio la mostra (dati di un altro account rimasti sul dispositivo) | test unitari ed e2e |

### Cloud (Supabase)
| Controllo | Stato |
|---|---|
| RLS attiva su ogni tabella, nessun permesso ad `anon`, scritture solo tramite `push_records`, ogni funzione con `search_path` vuoto, bucket privati con limite di peso e tipo. Il test guarda **tutto** lo schema, quindi vale anche per le tabelle future | test SQL (`supabase/tests/60_hardening.sql`) |
| Un utente non legge, non riceve e non cancella nulla di un altro; un token senza utente o di un account cancellato non fa nulla | test SQL |
| Limiti: 500 righe per invio, 4 MiB per record, nomi di collezione stretti, orologi oltre 60 s nel futuro rifiutati | test SQL |
| Lo storico oltre 30 giorni di chi scrive si cancella a ogni invio; cancellare l'account cancella record e storico | test SQL |
| Quota per account: al massimo 200 000 record (solo le chiavi nuove contano: aggiornare e cancellare funziona anche a quota piena) e 120 invii al minuto, in `push_records`; rifiuto per intero, nulla scritto, con `PT413`/`quota-rows` e `PT429`/`rate-limited` (HTTP 413/429) e un messaggio leggibile. Limiti modificabili solo dal proprietario in `sync_limits`. Il controllo sta dopo il lock per utente: due invii concorrenti non superano la quota | test SQL (`80_sync_quota.sql`) e prova di concorrenza con due sessioni (`concurrency/quota_*.sql`) |
| Il client mostra «spazio pieno» (`quota-exceeded`) o «troppi invii» (`rate-limited`), non ritenta a raffica e **non perde nulla**: le scritture restano in coda sul dispositivo | test del pacchetto sync (trasporto ed engine) |
| Cancellazione dell'account in un passo: funzione Edge `delete-account` (token verificato; conferma letterale richiesta; cartella dell'utente svuotata con l'API Storage, **solo** la propria, poi eliminazione dell'utente; se le foto falliscono l'utente resta, se l'utente fallisce si può ripetere). Il client chiede due conferme e la parola ELIMINA, in Impostazioni › Account | test della funzione con Storage finto, test del client, e2e con server finto (`account-delete.spec.ts`) |
| Storico: `purge_record_history('30 days')` pianificata ogni giorno alle 03:17 UTC con pg_cron (migrazione `20261225110000`; senza pg_cron non fa nulla e lo dice) | test SQL (`90_purge_schedule.sql`: nessun pg_cron, doppia esecuzione, il comando eseguito cancella solo oltre 30 giorni) |
| Foto: 500 MB per account e stop a 950 MB nell'intero progetto, imposti da RLS sull'inserimento; un account vede solo il proprio spazio e i propri nomi; un account con foto non si può cancellare finché la sua cartella non è vuota | test SQL (`70_photo_quota.sql`); da confermare sul progetto dev |
| Migrazioni riapplicabili senza effetti | test SQL per l'ultima; lettura per le precedenti |

I test SQL girano su un PostgreSQL locale con un sostituto minimo degli schemi `auth` e `storage`: **non** provano la configurazione del progetto reale.

### Offline, uscita e cancellazione
- La cache del service worker contiene solo i file dell'app (test). Le foto private si scaricano senza passare dalla cache HTTP (test).
- Un aggiornamento si applica quando la persona lo accetta (lettura).
- **Esci** chiude la sessione su questo dispositivo e lascia i dati, come dichiarato nella schermata.
- **Impostazioni › Dati › Cancella tutto da questo dispositivo** (nuovo) toglie record, chiavi, quarantena, punti di ripristino, foto, bozze, impostazioni e sessione; il cloud resta (test unitario ed e2e). Un'altra scheda di Sinew rimasta aperta può riscrivere qualcosa: il testo chiede di chiuderla.

### Dipendenze e CI
| Controllo | Stato |
|---|---|
| `pnpm audit --prod`: nessuna vulnerabilità. Prima: 2 alte (`react-router`) | eseguito 24/12/2026 |
| `pnpm audit`: 3 moderate (prima 25, di cui 2 critiche), solo in strumenti di sviluppo: `minimatch` via eslint, `glob` via workbox (SNW-2005) | eseguito 24/12/2026 |
| Versioni esatte, lockfile, pacchetti pubblicati da almeno 14 giorni; script di installazione bloccati, e uno nuovo fa fallire l'installazione | eseguito |
| Licenze di produzione tutte permissive (MIT, Apache-2.0, ISC, 0BSD, Unlicense, OFL-1.1) | eseguito |
| Azioni GitHub fissate per SHA, permessi minimi, credenziali git non lasciate su disco, segreti solo nei passi che li usano | lettura; **da verificare alla prima esecuzione** |

## Che cosa esce dal dispositivo

| Verso | Che cosa | Quando |
|---|---|---|
| Supabase (il progetto dell'app) | Record, miniature di alimenti e foto dei progressi, e-mail dell'account | Dopo accesso e collegamento |
| Google Gemini | Le foto scelte; testo o foto di una ricetta; nome, note e valori di un alimento. Nessun nome, e-mail, peso o identificatore | Solo premendo il pulsante, con la propria chiave |
| Open Food Facts | Codice a barre o parole cercate | Cercando o leggendo un codice |
| Open Prices | Il solo codice a barre | Toccando «Cerca su Open Prices» |
| USDA FoodData Central | Parole cercate e chiave USDA | Premendo «Genera da USDA» |
| intervals.icu | Chiave e id atleta. Lettura all'apertura e ogni 30 minuti, se collegato; flussi secondo per secondo solo aprendo il dettaglio di una sessione (non si salvano). **Scrittura** (POST/PUT di un solo evento) solo dalla schermata «Invia» (`/intervals/send`), dopo l'anteprima e con un tocco; mai cancellazioni | Come indicato, se collegato |
| Open-Meteo (`api.open-meteo.com`) | Latitudine e longitudine **arrotondate a 2 decimali (~1 km)**. Nessuna chiave, nessun cookie (`credentials: omit`, `no-referrer`) | Aprendo «Meteo», con un luogo scelto |
| Open-Meteo geocoding (`geocoding-api.open-meteo.com`) | Il nome del luogo cercato | Cercando un luogo in «Meteo › Luogo» |

**Posizione (V1.3).** `Permissions-Policy` passa da `geolocation=()` a `geolocation=(self)`: il browser chiede il permesso solo quando si tocca «Usa la posizione del dispositivo»; non c'è mai richiesta automatica. Il luogo (nome e coordinate arrotondate) resta in `localStorage` (`sinew.weather.place`), validato con Zod, **fuori da backup, sync ed export**. Termini Open-Meteo letti il 24/12/2026: gratuito per uso non commerciale, meno di 10 000 chiamate al giorno, attribuzione CC BY 4.0 (mostrata nella schermata). Test: `apps/web/src/security/headers.test.ts`, `features/weather/Weather.test.tsx`, e2e `design-audit-connected.spec.ts`.

Come ogni sito, questi servizi vedono anche l'indirizzo IP. Google tratta ciò che riceve secondo i termini dell'API Gemini e, con la chiave gratuita, può usarlo per migliorare i propri servizi: ora è scritto accanto al campo della chiave. I termini non sono stati riletti in questa revisione (rete verso servizi esterni esclusa dall'incarico): da ricontrollare prima della 1.0.

## Rischi residui

| Rischio | Gravità | Seguito |
|---|---|---|
| Quote e limite di frequenza di `push_records`, cancellazione account (`delete-account`) e job pg_cron sono provati solo su Postgres locale e con server finti: i codici `PT413`/`PT429` come arrivano da PostgREST, la funzione con la chiave di servizio vera e il job in `cron.job` vanno visti sul progetto dev | bassa | SNW-5800, SNW-5801, SNW-5802 |
| Il limite di 120 invii al minuto è una finestra fissa per account; un rifiuto per frequenza non si riprova da solo fino al ciclo di sync successivo | bassa | SNW-5804 |
| La sessione è in `localStorage`, leggibile da codice eseguito nella pagina: la difesa è la CSP | bassa | accettato, è il modello di Supabase per le app senza server |
| La chiave USDA è nell'indirizzo della richiesta | bassa | SNW-2004 |
| Strumenti di sviluppo con 3 avvisi moderati | bassa | SNW-2005 |

## Prima della produzione

1. Supabase › Authentication: **disattivare le registrazioni pubbliche**. La chiave dell'app è pubblica: se restano aperte, chiunque può crearsi un account anche se l'interfaccia non lo offre (SNW-2000).
2. Supabase: password di almeno 12 caratteri, verifica delle password compromesse se disponibile, limiti di frequenza dell'accesso controllati, URL di ritorno limitati all'host di Sinew.
3. Impostare `VITE_SUPABASE_URL` e `VITE_SUPABASE_PUBLISHABLE_KEY` di produzione nella build: la CSP segue da sola.
4. Applicare le migrazioni e controllare i suggerimenti di sicurezza nel pannello Supabase.
5. Provare dal vivo, sul progetto **dev** prima, quanto qui sopra è provato solo con finti: `docs/PRODUCTION.md` §3c (quote, funzione `delete-account`, pg_cron).
6. Sull'host pubblicato, controllare gli header con gli strumenti del browser e aprire le schermate con la console: nessuna violazione della policy.

## Segnalare un problema

Se la repository è pubblica, **non** aprire una issue con i dettagli: usare *Security › Report a vulnerability* su GitHub, se attivo, oppure scrivere in privato al proprietario. Indicare versione (Impostazioni › Informazioni), passi per riprodurre ed effetto; mai allegare backup, chiavi o foto veri. Se una chiave è finita in un posto sbagliato, revocarla subito presso il servizio: toglierla dal file non basta.
