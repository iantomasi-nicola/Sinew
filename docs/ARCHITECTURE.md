# ARCHITECTURE — Sinew

Stato: **proposta approvata a livello di direzione (27/10)**; la scelta definitiva del motore di sync segue lo spike R1 (`docs/adr/0002-sync.md`). Nessun codice ancora.

## 1. Stack e motivazioni

| Livello | Scelta | Perché | Alternative scartate |
|---|---|---|---|
| Linguaggio | **TypeScript strict** (+ `noUncheckedIndexedAccess`) | Ogni errore del vecchio (TDZ, null/0, id) diventa errore di compilazione | JS puro |
| UI | **React 19** | Ecosistema di primitive accessibili (Radix), drag&drop (dnd-kit), massima familiarità per più IA in parallelo; il costo (~45 KB gzip) è accettabile con budget | Svelte/Solid: più leggeri, ma meno librerie a11y/dnd mature e meno prevedibili per più agenti; Preact come ottimizzazione futura |
| Build | **Vite** + `vite-plugin-pwa` (Workbox) | Standard, rapido, code-splitting per rotta | Next.js (SSR inutile per una PWA statica) |
| Routing | **TanStack Router** (tipizzato) | Fogli/modali come rotte, parametri tipizzati | React Router |
| Dati locali | **IndexedDB via Dexie** (`liveQuery` per UI reattiva) | Maturo, transazioni, indici; `navigator.storage.persist()` | SQLite-wasm/OPFS: potente ma più pesante e ancora con attriti su Safari; rivalutabile |
| Validazione | **Zod** su ogni confine | Ripristini malformati e backup ostili non rompono l'app | — |
| Stato UI | Zustand (solo stato effimero) | Lo stato di dominio vive nel DB, non in memoria | Redux |
| Stile | **CSS Modules + custom properties + `@layer`**, token come fonte unica | Nessuna guerra di specificità; token testabili (contrasto) | Tailwind (utilitarie + design system proprietario = doppia lingua), CSS-in-JS runtime |
| Grafici | SVG propri sopra `d3-scale/shape` | Coerenza di token, peso minimo, piena accessibilità | Chart.js/Recharts (look generico, peso) |
| Cloud | **Supabase** (Postgres + Auth + RLS + Realtime + Storage + Edge Functions) | Già usato, UE, piano gratuito, RLS adatta al multi-account | Firebase (NoSQL, lock-in), PocketBase (serve hosting), Cloudflare D1 (manca auth) |
| Hosting | **Cloudflare Pages** (+ `_headers`, anteprime per PR) | Header CSP/COOP veri; deploy per branch | GitHub Pages (niente header) |
| Test | Vitest, fast-check, Playwright (+axe, visual), pgTAP (RLS), MSW | Vedi §7 | — |
| Qualità | ESLint + `eslint-plugin-boundaries`, Prettier/Biome, stylelint, size-limit, Lighthouse CI, commitlint | Le regole di architettura sono **eseguite**, non solo scritte | — |

### Struttura (monorepo pnpm)
```
apps/web              PWA (rotte, composizione, i18n)
packages/domain       TS puro, zero dipendenze UI/IO: unità, soldi, ledger, piano, spesa, energia, BIA, parser script
packages/data         schemi Zod, Dexie, repository, migrazioni locali, sync engine (con adapter)
packages/ui           token + componenti + grafici (design system)
packages/integrations intervals.icu, Open Food Facts/Prices, gateway AI, BLE/MiBeacon
packages/migrate-v0   importatore del vecchio Engine
supabase/             migrazioni SQL, policy RLS, test pgTAP, edge functions
docs/ e e2e/          documentazione condivisa e test end-to-end
```
Regole di dipendenza (lint): `domain` non importa nulla; `data` importa `domain`; `integrations` importa `domain` e `data`; `ui` non conosce il dominio; `apps/web` compone. **Proprietà per pacchetto** in `CODEOWNERS`.

## 2. Modello dati e sincronizzazione

### 2.1 Domini e il principio "tre cose diverse"
```
StockMovement   (REALE)       acquisto | consumo effettivo | correzione | scarto   — append-only
MealPlanEntry   (PIANIFICATO) giorno, pasto, riferimento a alimento/ricetta, quantità
MealLog         (EFFETTIVO)   cosa è stato mangiato davvero (può discostarsi dal piano)
```
- **Giacenza** = somma dei `StockMovement` (mai un campo modificato a mano).
- **Proiezioni** (scorta alla data X, bisogno della settimana, lista della spesa, data di esaurimento) = **funzioni pure** di piano + movimenti. Non scrivono mai: l'invariante "le proiezioni non alterano la giacenza" vale per costruzione e si dimostra con property test (`Σ pianificato = coperto + da comprare`).
- Un consumo effettivo genera un movimento; annullare = movimento inverso con riferimento al primo (no flag `took`).

### 2.2 Tipi che uccidono i bug storici
- `Quantity { amount, unit }` con dimensione (massa/volume/pezzi/confezione); conversioni tra dimensioni **solo** con densità o peso del pezzo/confezione dichiarati, altrimenti errore esplicito (mai conversione arbitraria).
- `Money { minor: int, currency }` con provenienza `observed | user | ai-estimate` (+ modello, data, unità di riferimento, conferma).
- `Option` esplicito: `null` ≠ `0` ovunque (nutrienti, impedenza, peso).
- `Provenance { kind: measured | derived | estimated, source, method, algoVersion, confidence }` su ogni grandezza energetica e corporea.

### 2.3 Sincronizzazione (il modulo più rischioso — spike prima di tutto)
Il vecchio sistema (un jsonb per percorso + unioni scritte a mano) ha prodotto 4 difetti gravi. Proposta:

- Tabella `records(user_id, collection, id uuid, data jsonb, hlc text, deleted bool, server_seq bigint)` con RLS per `auth.uid()`; **un record = una riga**, id UUID stabile; i dati sono per lo più *eventi immutabili* (movimenti, log, pesate) o piccole entità: il conflitto è raro.
- **HLC (hybrid logical clock)** generato dal client per risolvere i conflitti senza fidarsi dell'orologio; il server rifiuta HLC nel futuro oltre una soglia.
- **Outbox** locale in IndexedDB; push tramite una funzione SQL `push_records(batch)` con upsert **condizionato** (vince l'HLC maggiore, il perdente viene restituito); idempotente per (id, hlc).
- **Pull** per cursore `server_seq` con applicazione idempotente; le sequenze di Postgres non sono ordinate per commit, quindi `push_records` prende un advisory lock per utente prima di assegnarle (ADR 0002, spike R1: la finestra di sovrapposizione non serve più). Realtime solo come *suggerimento* di rifare il pull.
- **Conflitti**: record-level LWW per HLC; la versione perdente resta in `record_history` per 30 giorni ed è visibile ("conflitto risolto, vedi versione precedente"). Insiemi e contatori sono modellati come record separati, non come campi.
- **Primo accesso** (corregge il difetto GRAVE #1): macchina a stati `non collegato → collegamento (scelta esplicita: unisci / usa cloud / usa locale) → sincronizzato`; nessun dato locale viene sovrascritto prima che esista uno snapshot del server verificato e un punto di ripristino locale.
- **Test**: simulatore deterministico a più client con rete difettosa (perdite, duplicati, riordini, orologi sballati) e property test "convergenza: dopo lo scambio completo tutti i client hanno lo stesso stato" — scritto **prima** del sync engine.
- **Alternative valutate**: RxDB (replicazione con plugin Supabase), PowerSync (servizio aggiuntivo, piano gratuito limitato, regole YAML), ElectricSQL (solo lettura sincronizzata, scritture a parte). Con un utente e pochi dispositivi, un layer sottile e testato dietro un'interfaccia `SyncAdapter` costa meno e non crea dipendenza. **Decisione D3 presa dopo lo spike R1 (27/10/2026): layer sottile**, con le modifiche di ADR 0002: lock per utente in `push_records` al posto della finestra di sovrapposizione, regole per gli orologi nel futuro, ack dell'outbox per (chiave, HLC). Dettagli e confronto in `docs/adr/0002-sync.md`.

### 2.4 Sicurezza e privacy
- RLS su ogni tabella, test pgTAP con **due utenti**; `service_role` mai nel client o nella repo; chiave pubblica "publishable" nel client.
- Dati di salute = categoria particolare (GDPR art. 9): regione UE, minimizzazione dei log, esportazione e cancellazione account, nessun analytics di terzi.
- **Chiavi utente** (AI, intervals.icu, bind key S400): **solo sul dispositivo**, mai nel cloud né nel backup di default; esportazione opzionale cifrata con passphrase (PBKDF2 + AES-GCM). Il rischio XSS si riduce alla radice (React non inietta HTML) + CSP rigorosa senza `unsafe-inline` (stili in file, non in attributi).
- Registrazioni disattivate in Supabase (invito) finché è uso personale (C4).

### 2.5 Particolarità di iPad e Safari (da progettare, non da scoprire)
- Safari cancella i dati di un sito dopo ~7 giorni senza uso se **non installato**: l'app deve chiedere `navigator.storage.persist()`, **mostrare lo stato "dati al sicuro nel cloud: sì/no"** e invitare all'installazione.
- Web Push su iPadOS solo da app installata; niente Background Sync: la sync parte all'apertura e a connessione ripristinata.
- Web Bluetooth **non esiste** su iPad/Safari: vale il fallback.

## 3. Metriche concrete (budget applicati in CI)

**Prestazioni** (Pixel 9a profilo mobile throttled; iPad Air 4 su dispositivo):
| Metrica | Obiettivo |
|---|---|
| JS iniziale (rotta Today) | ≤ 170 KB gzip (oggi: 564 KB gzip per l'intera app inline) |
| LCP / INP (p75) / CLS | < 1,5 s / < 200 ms (< 100 ms nel drag del planner) / < 0,05 |
| Riapertura offline dell'app shell | < 1 s |
| Avvio con 1 anno di dati (≈365 giorni × 30 voci) | interattivo < 300 ms dal DB locale |
| Drag nel planner settimanale | 60 fps su desktop |

**Usabilità** (script Playwright che *contano i tocchi*, falliscono se superano il budget):
| Azione | Budget |
|---|---|
| Registrare la pesata mattutina | ≤ 2 tocchi dall'apertura (0 se arriva dalla bilancia) |
| Aggiungere un alimento noto a un pasto | ≤ 3 tocchi |
| Copiare un giorno in un altro | ≤ 2 azioni |
| Avviare l'allenamento del giorno | ≤ 2 tocchi |
| Segnare "comprato" in lista | 1 tocco |

**Accessibilità**: WCAG 2.2 AA, axe senza violazioni, bersagli ≥ 44 px su touch, focus visibile, tutto operabile da tastiera.

## 4. Strategia di test

| Strato | Strumenti | Cosa copre |
|---|---|---|
| Unit | Vitest | Dominio: unità, soldi, ledger, proiezioni, energia, BIA, parser script |
| Proprietà | fast-check | Invarianti: Σ piano = coperto + da comprare; convergenza sync; round-trip export/import; conversioni di unità |
| Numeri indipendenti | tabelle calcolate a mano nelle spec | Ogni formula scientifica (due strade di calcolo, tolleranza 1e-9) |
| Integrazione | Vitest + Dexie fake + MSW | Repository, outbox, importatore con fixture sporche |
| Database | pgTAP | RLS a due utenti, funzione `push_records`, cursori |
| E2E | Playwright (3 viewport, tema scuro) | Flusso completo: **piano 7 giorni → ricette → dispensa → spesa → acquisto → consumo → reload/offline/sync** |
| PWA | Playwright + CDP | Installazione, aggiornamento, offline, ritorno della rete |
| Visual | Playwright snapshot in container fisso | Schermate chiave × 3 viewport (tema scuro), orologio congelato |
| Qualità | axe, Lighthouse CI, size-limit | Accessibilità e budget |
| Regressione utente | un test per ogni bug che segnali | Parte con L202, L132/139, L162, XSS ids |

**Definition of Done** (ogni PR): funzione che opera; test scritti *prima* del fix per i bug; unit+integrazione verdi; E2E dei flussi toccati; 3 viewport verificati; dati coerenti dopo reload; documentazione e backlog aggiornati; nessuna regressione critica; bundle entro budget.

## 5. Migrazione dal vecchio Engine (reversibile, ripetibile)

- Il **vecchio Engine non viene toccato**: l'importatore legge, non scrive.
- **Sorgente**: il file di backup JSON dell'utente + (per le foto) una schermata "Importa da Engine" che accede **in sola lettura** al vecchio progetto Supabase con le credenziali dell'utente, in memoria, scaricando documenti e bucket `progress`. La password non viene salvata.
- **Parser tolleranti** (schemi "legacy" Zod): ciò che non si può interpretare va in un **rapporto di quarantena**, non fa fallire l'import. Valori `0` ambigui diventano "sconosciuto" con flag di verifica.
- **ID deterministici** (UUIDv5 da percorso+id vecchio) ⇒ l'import è **idempotente** e rilanciabile.
- **Convivenza (richiesta B3)**: finché l'utente usa entrambe, l'import è a senso unico vecchio → nuovo e ripetibile; un record modificato nel nuovo viene marcato `possesso: nuovo` e **non viene più sovrascritto** dagli import successivi (finisce nel rapporto conflitti). Una sync bidirezionale tra due modelli dati diversi sarebbe proprio un "accrocchio": la sconsiglio. Quando decidi il **cutover** il vecchio resta in sola lettura.
- **Prova di parità**: dry-run con diff (quanti alimenti, giorni, pesate, foto; somme di controllo come kcal totali per mese e peso medio per mese confrontati col vecchio) prima di scrivere.
- **Rollback**: l'import scrive solo nel nuovo progetto; per annullarlo basta cancellare i record con `origin = legacy` (o azzerare il progetto dev).
