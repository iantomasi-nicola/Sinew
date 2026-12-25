# ROADMAP — Sinew

Lo **stato corrente** di ogni milestone è nella tabella in fondo («Stato corrente»), aggiornata a ogni avanzamento; lo stato dichiarato nel vecchio Engine è solo evidenza. Taglie: S ≤ ½ g · M ≈ 1–2 g · L ≈ 3–5 g · XL > 1 sett. (lavoro agente + revisione; non sono date). Una release per milestone (staging libero, produzione con conferma). Eventi che condizionano i tempi: **Sottozero** (fine novembre 2026), **Stramilano** (marzo 2027).

Ogni milestone ha uno stato: `Da fare` · `In corso` · `In verifica` · `Su staging (in attesa di collaudo)` · `Pubblicata` · `Approvata`.

## Strategia di rilascio: BETA prima, poi V1.0 definitiva

**Decisione dell'utente (27/10/2026):** sviluppare **subito** una **beta online il prima possibile, già funzionante e con tutto ciò che è previsto da V1**; poi raffinare fino alla **V1.0 definitiva**. Criteri di ingresso in `docs/PRODUCT_SPEC.md` §2bis.

### Fette verticali (ampiezza prima della profondità)
Ogni fetta si chiude con un deploy su **staging** (`1.0.0-beta.N`), provabile dall'utente, e usa le milestone R già definite. Dentro una fetta si fa la forma **minima ma intera** di ogni funzione; le rifiniture vanno nel backlog di raffinazione (`docs/LEGACY_MAP.csv`, target «V1-final»).

| Fetta | Contenuto | Milestone | Perché in questo ordine |
|---|---|---|---|
| **B1 Fondamenta usabili** | Dominio (quantità, soldi, ledger), sync, account, primo accesso sicuro, backup | R2, R4a, R4b (R3 fatta) | Senza dati al sicuro e sync non si può usare nulla ogni giorno |
| **B2 Cibo** | Alimenti, ricette, dispensa, spesa, piano pasti giorno/settimana, costi | R6, R7, R8 | È l'azione più frequente dell'utente: pianificare i pasti |
| **B3 Misure ed energia** | Check-in, kcal, TDEE, report dell'andamento della dieta, S400 e condivisione | R9, R10, R16 (parte report e progressi) | Seconda e terza azione più frequente: check-in/kcal e report |
| **B4 Allenamento** | Record e massimali, zone di corsa, goal, planner (sposta/cambia), script intervals con anteprima, Workout Live | R14, R15, R11 | Completa V1 |
| **B5 Passaggio** | Migrazione dal vecchio Engine, foto, PWA su dispositivi reali, **beta in produzione (con conferma)** | R12 + parte di R13 | Il vecchio Engine resta online finché la beta non è usabile |

Le fette B1 e B2 si possono avviare in parallelo tra due AI solo se i pacchetti non si sovrappongono (`docs/START_HERE.md` §5). Le funzioni che minacciano i tempi si consegnano nella forma semplificata (`S` della mappa) e la rifinitura va nel backlog.

### V0.5 Alpha «daily usable» (decisione dell'utente, 28/10/2026)
Sequenza: **V0 Foundation → V0.5 Alpha → V1 Beta (B1–B5) → V1 Stable.** La V0.5 non è una seconda beta: è il **più piccolo insieme coerente che l'utente può usare ogni giorno**, con persistenza locale, offline, export/restore verificati e importazione sicura dei dati fondamentali da Engine. Non sostituisce le fette B1–B5: ne anticipa il sottoinsieme sul **percorso critico** e il resto della beta continua dopo.

**Must Have V0.5** (nessuno rimandabile alla beta): Foods (cerca, aggiungi, modifica) · Recipes (ingredienti, porzioni, totali) · Meal Plan (giorno, quantità, kcal e macro, consumato effettivo, settimana semplice) · **Shopping List + Pantry (priorità massima)**: lista generata dal piano e dalle ricette, sottrazione della dispensa, confezioni/unità/prezzi, extra non alimentari, spunta che aggiorna la dispensa con annulla, aggiornamento automatico, offline · **Open Food Facts (alta)**: ricerca per nome e barcode, scanner da telefono, import nutrienti, duplicati, dati mancanti `null`, cache locale ed errori API · **intervals.icu in sola lettura (alta)**: attività, allenamenti pianificati, wellness (peso, passi), cache e offline, nessun doppio conteggio energetico; credenziali solo sul dispositivo; scritture solo con «Invia a intervals.icu» + conferma, dopo verifiche · Check-in (peso e dati essenziali, storico, correzione) · Energy (BMR/TDEE/target dal registro scientifico, misurato/derivato/stimato, niente doppio conteggio NEAT/EAT) · Progress (trend del peso, riepilogo nutrizionale, andamento giorno/settimana).
**Resta nella Beta:** Workout Live completo, S400, AI complessa, report premium, ottimizzatori, foto, rifiniture grafiche e animazioni, automazioni secondarie.

**Percorso critico (stato al 28/10, verificato sul codice):**
1. *Già fatto, senza UI:* dominio (quantità, soldi, ledger, cibo, ricette, piano, spesa/dispensa, check-in, abitudini), ponti dati con quarantena, sync, account, backup.
2. *In corso (sessione secondaria, parti pure):* Open Food Facts (`offmap` + `off-records`), intervals.icu in lettura (`intervalsicu` + `icu-records`), importatore Engine (R12, prima i dati fondamentali), inventario di riuso `docs/LEGACY_REUSE.md`.
3. *Da fare (principale):* schermate Foods → Recipes → Plan → Pantry/Shopping → Check-in/Progress (R6–R9, R16 minimi); scanner barcode; Energy da `packages/science` (R-SCI: BMR/TDEE con formule attive nel registro); collegamento di OFF e intervals.icu (rete, credenziali sul dispositivo); e2e di tutta la catena (SNW-284); test differenziali Engine→Sinew (SNW-285).
4. *Collaudo:* piano di prova reale di almeno 7 giorni; la V0.5 è «approvata» solo dopo il collaudo dell'utente.

**Criteri di completamento:** flussi prioritari end-to-end · dati vivi a reload e riapertura · offline dichiarato e verificato · export e restore funzionanti · formule testate numericamente (due strade) · nessun bug critico noto nei flussi inclusi · telefono e desktop · migrazione minima verificata su dati sintetici · funzioni mancanti riconoscibili nell'app.

**Test end-to-end obbligatorio:** Open Food Facts → Foods → Recipes → Meal Plan → Pantry → Shopping List → acquisto → consumo → Check-in + intervals.icu → Progress, verificando quantità, nutrienti, persistenza e offline (backlog SNW-284).

**Obiettivo temporale proposto (da confermare dall'utente):** beta usabile prima di **StraMilano Sotto Zero (29/11/2026)**. Non è una promessa: è un obiettivo da verificare a ogni fetta; se non regge, si dichiara e si riduce la forma delle funzioni, **non** si tolgono funzioni dalla beta.

### Criteri di uscita: beta → V1.0 definitiva
1. R13 completata: budget di prestazioni rispettati, Lighthouse PWA, matrice dispositivi (Pixel, iPad, PC; Chrome, Safari, Firefox, Brave), revisione di sicurezza.
2. Nessun difetto noto che perda dati; tutti i bug segnalati in beta chiusi con test di regressione.
3. Formule scientifiche rivalutate sui dati reali dell'utente (es. 14+ giorni di dati S400) e rendiconto prima/dopo.
4. Logo e icone definitivi; rifiniture visive approvate dall'utente.
5. Vecchio Engine messo in sola lettura (cutover deciso dall'utente).
6. Approvazione esplicita dell'utente.

## Versioni

Rispetto alla tabella del prompt iniziale: aggiunta una fase **V0 Foundation** (non visibile all'utente ma obbligatoria per la qualità) e spostati Batteria/Journal verso Insights/Lifestyle.

| Versione | Obiettivo |
|---|---|
| **V1.0-beta** (`1.0.0-beta.N`) | **Tutte le funzioni di V1, già funzionanti e online il prima possibile** (vedi «Strategia di rilascio»); poi raffinazione |
| **V0 — Foundation** | Repo, monorepo, CI, design token, shell PWA, dati+sync, auth, migrazione di prova |
| **V1.0 — Athlete Essentials** | Come `docs/PRODUCT_SPEC.md` §2 |
| V1.1 — Nutrition Intelligence | Prezzi osservati/Open Prices, spese, micronutrienti, fueling, ricetta da link, notifiche, integratori, ottimizzatore. **Prima versione completa in locale il 24/12/2026 (stima 75%)**, rotte `/meals/*`; mancano: Web Push (SNW-2511), deploy di `recipe-import` (SNW-2502), fasce di carboidrati per carico (SNW-2510), promemoria di misure/foto/test (SNW-2514), scadenze e svuota-dispensa (SNW-300) |
| V1.2 — Training | Schede, progressioni, esercizi, storico, record/PB, story allenamento |
| V1.3 — Connected Athlete | **Fatto in locale (24/12/2026, ramo `ai/v1x/connected`, da integrare e collaudare):** dettaglio sessione intervals.icu con flussi (FC, passo, quota, parziali al km), invio esplicito con anteprima e un tocco (mai cancellazioni), meteo Open-Meteo per gli allenamenti all'aperto (luogo solo sul dispositivo), attrezzatura con usura e soglie dichiarate dall'utente. **Backlog:** fattore kcal per dispositivo (serve scienza), cancellazioni verso intervals.icu, import attrezzatura da intervals.icu, tracciato GPS, avvisi meteo (server), vedi SNW-3418…3425 |
| V1.4 — Insights | Grafici/dashboard avanzate, score, Level, batteria/sonno (solo se validati). **Prima versione completa in locale il 25/12/2026**: `/progress/insights` («Andamenti») con riepilogo e cinque aree (peso, cibo ed energia, allenamento, sonno e cuore, come stai e dolori), confronto 7/28/84 giorni col periodo prima, giorni registrati dichiarati, tabella sotto ogni grafico. Sonno e HRV solo descrittivi (SCI-WE-01/02). **Score, Level, batteria e indici di recupero respinti** per mancanza di prove (`SCIENTIFIC_METHODS.md`, «Non adottate»). **Andamenti 2 (25/12/2026, locale):** periodo scelto a mano con confronto col periodo prima e con l'anno prima, valore al tocco/tastiera, tabella visibile in ogni grafico. **Carico sRPE fatto il 25/12/2026** (SNW-5600, SCI-TR-07, nel Registro di Allenati: ramo locale; qui era citato come SNW-3501, che è la HRV importata). Restano SNW-3501, SNW-4400…4404 e SNW-5601…5605 |
| V1.5 — Lifestyle | Journal, DOMS, benessere — **fatto in forma minima intera (24/12/2026)**: Diario (note, etichette, ricerca), Come stai (umore, energia, stress, sonno percepito, medie con copertura), Dolori per gruppo muscolare con storico; rotte `/progress/journal`, `/progress/wellbeing`, `/progress/soreness`; nessun punteggio. Restano promemoria, heatmap mensile, correlazioni, riepilogo AI (SNW-2801..2806) |
| V1.5.x — Raffinamento UX/UI | Audit dei flussi quotidiani con conteggio dei tocchi («aprirla meno»), movimento e stati (vuoto, errore, caricamento, salvataggio) con `prefers-reduced-motion`, layout propri per tablet e desktop, coerenza tra schermate sorelle, test di misura permanenti. Parte in parallelo alle versioni 1.6–2.0 e chiude prima della 1.0 se il collaudo lo richiede (25/12/2026). |
| V1.6 — Dati e fiducia | **fatto in forma intera (25/12/2026, ramo `ai/v1x/data-trust`, locale)**: file di backup con elenco collezioni e conteggi verificati + backup completo riletto prima della consegna; anteprima a secco dell'importazione (nuovi/sostituiti/già uguali/non validi, collezioni) in `/settings/restore`; cronologia per dato (`record_history`, ultime 20 versioni, solo su questo dispositivo) in `/settings/history` con ripristino annullabile; promemoria backup già coperto (esporta il completo, dichiara l'età). Resta: prove su Supabase vero (dopo la tua conferma, SNW-3907) e rifiniture SNW-3903..3906 |
| V1.7 — Salute misurata | Misure inserite a mano (pressione, glicemia, esami del sangue) solo come andamenti e promemoria, senza giudizi clinici; impedenza della bilancia solo con metodo dichiarato. **Stato 25/12/2026:** misure, andamenti, promemoria, backup e scheda nel Report pronti sul ramo `ai/v1x/health-measures` (da integrare); l'impedenza non è stata toccata. |
| V1.8 — Allenamento avanzato | **Fatto in locale il 25/12/2026 (ramo `ai/v1x/training-3`)**: sessioni analoghe (`/intervals/activities/:id/similar`, criteri ±10% dichiarati, tabella e grafici) e percorso GPS come disegno SVG senza mappa né servizi (coordinate solo in memoria). **Non fatti:** giri del dispositivo (l'API non li espone, SNW-4102), mappa con tile (SNW-4103), periodizzazione (scheda SCI-TR-06: nessuna regola automatica; blocchi manuali SNW-4104), segmenti su percorso (SNW-4106). |
| V1.9 — Cibo senza fatica | **Fatto in locale (25/12/2026, ramo `ai/v1x/food-3`, da integrare e collaudare):** pasti ricorrenti (regole che il piano propone precompilate, conferma a un tocco, mai scrittura automatica; da un pasto o da un modello; `/meals?sheet=recurring`) e piatto da foto (`/foods/dish`: stima AI con la tua chiave, sempre «Stimato», conferma prima di salvare; client AI finto nei test, **nessuna prova con chiave reale**). **Seconda base dati NON inclusa:** USDA FoodData Central ha licenza CC0 ma chiede una chiave e copre i prodotti USA, le altre chiedono chiave o non hanno termini verificabili (SNW-4202). Restano SNW-4203…4206 |
| V2.0 — Advanced Athlete | Assistente AI con la tua chiave sul dispositivo, condivisione in sola lettura con allenatore o nutrizionista, app per smartwatch: le tre voci richiedono una tua decisione di prodotto prima di partire. Il modulo gara resta scartato (24/12/2026). **Assistente: nucleo fatto sul ramo `ai/v2/assistant` (25/12/2026), da integrare e da provare con una chiave reale (SNW-4300, SNW-4303); condivisione e orologio non iniziati, attendono le risposte alle domande in SNW-4301 e SNW-4302.** |

### Milestone di V0 + V1.0 (dipendenze, taglia, criteri di accettazione)
Taglie: S ≤ ½ g · M ≈ 1–2 g · L ≈ 3–5 g · XL > 1 sett. (di lavoro agente+revisione; **non sono date**: la qualità prevale sul calendario).

| # | Milestone | Dip. | Taglia | Accettazione |
|---|---|---|---|---|
| R0 | Foundation: monorepo, CI, lint dei confini, PWA vuota che si installa, deploy di anteprima, docs scheletro | — | M | CI verde; anteprima Cloudflare; Lighthouse PWA ok; budget attivi |
| R1 | **Spike sync** (confronto `docs/ARCHITECTURE.md` §2.3) + decisione scritta (ADR) | R0 | S | Simulatore di convergenza verde con l'opzione scelta |
| R2 | Dominio: unità/soldi/ledger/provenienza + property test | R0 | L | Invarianti dimostrate; zero dipendenze |
| R3 | Dati locali + schemi + backup/ripristino/esporta | R2 | M | Round-trip identico; ripristino malformato = quarantena, mai pagina bianca |
| R4a | Supabase **server**: schema, RLS, `push_records`/`pull_records`, test su Postgres reale | R1 | L | RLS con due utenti; ordine dei cursori sotto concorrenza; stessa semantica del simulatore |
| R4b | **Client** di sync (`packages/sync`, `SyncAdapter`) + auth + primo accesso; il simulatore di R1 diventa la suite | R3, R4a | XL | Convergenza multi-client; primo accesso sicuro |
| R5 | Design system v1 + shell + navigazione a URL | R0 | XL | Token testati; 3 layout; Indietro corretto per costruzione; **reazione dell'utente allo style guide su staging prima delle schermate di dominio** |
| R6 | Foods & Recipes (+ OFF, barcode, AI etichetta/stima/prezzo) | R3,R5 | XL | Flussi di creazione senza perdere la bozza; prezzo AI con provenienza |
| R7 | Pantry & Shopping (motore a ledger) | R2,R6 | L | Scenario 7 giorni verde, anche offline e sync |
| R8 | Meal Plan (giorno + settimana desktop) | R6,R7 | XL | Drag/tastiera/undo; budget INP; costi |
| R9 | Check-in & Energy + intervals.icu minimo | R3,R5,R-SCI | XL | Test numerici indipendenti; niente doppio conteggio; "come è calcolato" |
| R10 | S400: BLE + dati grezzi + equazione sperimentale + condivisione | R9 | L | Vettori di test da ricostruire (vecchio `BIA_PROPOSAL.md` §5, da rileggere); formula scelta in R-SCI con fonti |
| R11 | Workout Live | R5 | XL | Macchina a stati; salvataggio/terminazione testati; volumi separati |
| R12 | Migrazione dal vecchio Engine | R3,R6–R9 | L | Dry-run con parità; idempotenza |
| R-SCI | **Revisione scientifica** (BMR/TEF/NEAT/EAT/TDEE/calibrazione, composizione corporea, zone, previsione gara, 1RM): `SCIENTIFIC_METHODS.md` con fonti e stato di verifica | — (può partire subito, in parallelo a R0) | L | Ogni formula con PMID/DOI, test numerico a due vie, stato di verifica dichiarato |
| R14 | Training core 1: record e massimali, zone di corsa, goal | R3, R5, R-SCI | M | Test numerici delle zone/1RM; goal con storico |
| R15 | Planner allenamenti + script intervals (parser, editor, anteprima grafica per sport); intervals.icu in lettura | R5, R9 | XL | Sposta/cambia workout con undo; parser con test di proprietà; **decisione D13** su scrittura verso intervals.icu |
| R16 | Report, abitudini, progressi del fisico, costi alimenti | R6–R9, R14 | L | Numeri dei report = numeri del dominio; costi coerenti col piano |
| R13 | Hardening: perf, a11y, sicurezza, PWA, matrice dispositivi | tutte | L | Budget rispettati; `/security-review`; V1.0 RC |

Percorso critico: R0 → R1 → R4. R5 può correre in parallelo a R2–R4 (owner diversi). **Per la beta l'ordine di lavoro è quello delle fette B1–B5** (sopra), non il numero della milestone.

## Rischi e criticità

| # | Rischio | Mitigazione |
|---|---|---|
| 1 | **Sync** sbagliata → perdita dati | Spike + simulatore + property test prima del codice; punto di ripristino locale sempre |
| 2 | **BIA senza riferimento**: senza DXA non si può dire se la stima è giusta | Confidenza "bassa" dichiarata; mostrare fonti affiancate; raccogliere dati grezzi ≥14 giorni; taratura quando avrai un riferimento. **Non** prometto precisione |
| 3 | Web Bluetooth solo su Chromium/Android | Interfaccia `ScaleSource`; fallback manuale e Vitals→intervals.icu; test su Pixel |
| 4 | iPad: eviction dei dati, push limitato | `persist()`, indicatore cloud, installazione guidata |
| 5 | Scope creep ("quasi tutte le funzioni") | Inventario con gate: ogni funzione entra solo dal backlog con ID |
| 6 | Coordinazione tra IA | CODEOWNERS, contratti, PR in bozza come claim |
| 7 | Limiti dei piani gratuiti (Supabase mette in pausa i progetti inattivi; Cloudflare/AI) | Verificare i limiti attuali in console; `dev` può dormire; AI sulle chiavi dell'utente |
| 8 | Stime AI scambiate per dati veri (prezzi, nutrienti) | `ProvenanceBadge`, conferma obbligatoria, Open Prices come verifica |
| 9 | Fonti scientifiche non lette sul testo primario | Stato per formula; solo "verificate/secondarie" in V1 |
| 10 | Migrazione di dati sporchi | Quarantena, dry-run, parità |
| 11 | Nome/marchio | Verifica formale EUIPO TMview/USPTO prima di registrare dominio/store |
| 12 | Giudizio visivo soggettivo | Style guide presentato all'utente su staging *prima* delle schermate di dominio; design review a ogni PR UI |
| 13 | Dipendenza da Open Food Facts/Prices (disponibilità, ODbL) | Cache, attribuzione, degradazione elegante |

## Avanzamento per versione (stima della principale, aggiornata il 18/11/2026)
Regola: `CLAUDE.md` «Percentuale di completamento per versione». Pesi del totale: V0 10% · V0.5 25% · Beta 40% · Stable 25%. Ogni riga conta «fatto» solo con codice + test eseguiti + UI verificata; il collaudo dell'utente è a parte.

| Versione | % | Cosa c'è / cosa manca |
|---|---|---|
| **V0 Foundation** (peso 10) | **95%** | Monorepo, CI, token e 3 palette, design in vetro, shell adattiva, PWA con aggiornamento, sync (server su Supabase dev + client), account, backup/ripristino, audit Lighthouse: fatti. Mancano: collaudo reale della sync con un utente su dev, protezione di `main` (serve una PR) |
| **V0.5 Alpha** (peso 25) | **95%** | Con interfaccia: Foods, Recipes, Open Food Facts, Scansiona/Foto/AI (da provare con chiave reale), Dispensa, Spesa, **Meal Plan**, Check-in, Progress, Energia + profilo, **intervals.icu in lettura**, **importazione dal backup Engine**. Mancano: riconciliare le schermate notturne col nuovo design e 20 e2e rossi (in corso), e2e della catena completa, confronti Engine→Sinew, collaudo su dispositivi reali e prova di 7 giorni |
| **V1 Beta** (peso 40) | **92%** (V1.3 non conteggiata: ramo locale non ancora integrato) | Fatti (12–18/11, in parte su staging da collaudare): integratori (schermata, scorte, aderenza), Workout Live rifatto, calendario con azioni (sposta/copia, check-in, `.ics`), energia fattoriale con tabella MET, composizione corporea dalla S400 con riferimenti multipli (DXA/plicometria/Xiaomi) senza battito, piano pasti con azioni veloci (swipe, tasti, svuota, scambio col trascinamento), foto e Nutri-Score da Open Food Facts. Già elencati al 13/11: sicurezza dei dati (database più nuovo del codice, backup completo con foto), azioni dal foglio del giorno del calendario, abbinamento allenamenti, `.ics`, tabella MET del Compendium 2024 (35 codici verificati), integratori e foto di Engine importati (formato letto dal sorgente, tolleranza obiettivo), audit UX di tutta l'app con guardiano di coerenza e di ritmo verticale. In corso: prima passata del redesign con la skill frontend-design (Oggi, Piano, Spesa, Check-in, Allenati, Energia). Mancano: redesign del resto, prova su dispositivi reali (bilancia S400, fotocamera, gesti del piano), swipe nella settimana e altre gestures (SNW-1453..1463), collaudo di 7 giorni, CI più veloce (SNW-1113). Motivo del salto 82→92: schermate e funzioni della lista integratori, Workout Live, calendario, energia, bilancia e piano pasti sono su staging; restano collaudo e rifiniture |
| **V1 Stable** (peso 25) | **24%** | Audit Lighthouse e budget in CI; mancano hardening, matrice dispositivi, revisione di sicurezza, rifiniture, logo e icone definitivi, approvazione |
| **Totale pesato** | **76%** | 0,10·95 + 0,25·95 + 0,40·92 + 0,25·24 = 76,05 (dal 72% del 13/11: Beta +10 e Stable +2 pesati; il totale di 73 indicato nella richiesta non corrisponde ai pesi e ai valori per versione, quindi si scrive 76). Il collaudo dell'utente resta a parte |

Comunicato all'utente a ogni multiplo del 10% (di una versione o del totale).

## Stato corrente
| Milestone | Stato |
|---|---|
| R0 Foundation | Su staging (in attesa di collaudo) — monorepo, CI verde, lint dei confini, PWA, budget, deploy: https://staging.sinew-bsh.pages.dev (27/10). Mancano: protezione di `main`, Lighthouse PWA in CI |
| R-SCI Revisione scientifica | In verifica — prima passata completata il 27/10: registro in `docs/SCIENTIFIC_METHODS.md` (14 voci, nessuna attiva); voci in sospeso elencate lì |
| R1 Spike sync | In verifica — simulatore e property test in `spikes/r1-sync` (verdi su 50 000 scenari), decisione in ADR 0002 (layer sottile, lock per utente). Fatto prima di R0 perché è puro codice e non ne dipende (lo spike sta in `spikes/r1-sync`, ora dentro il monorepo creato da R0) |
| R2 Dominio | **Fatto (da rivedere dalla principale)** — `Quantity`/conversioni (ADR 0007), `Money` e prezzi con provenienza, calendario, magazzino a movimenti e proiezioni (ADR 0008), nutrienti con «sconosciuto ≠ 0», `Food`, `Recipe` (scala, nutrienti con copertura, costo parziale); in `packages/data` gli schemi e i ponti dei record `foods`, `stock_movements`, `planned_consumption` passando dalle factory del dominio. Dominio 134 test, dati 225. Per la fetta B2 il dominio ha anche piano pasti (totali di giorno e settimana, target, copia/sposta/scambia, ponte col magazzino) e lista della spesa (confezioni intere, costo, extra, acquisti annullabili); collection `recipes` nei record. Dominio 191 test. Manca l'interfaccia |
| R3 Dati locali | **Fatto** (`packages/data`, 122 test, integrato il 27/10); da collaudare su Safari/iPad reale |
| R4a Supabase server | **Fatto, in verifica** — `supabase/` integrato (27/10): `push_records` con lock per utente, `pull_records`, RLS, retention; test SQL su Postgres 16 reale verdi (anche concorrenza). **Non applicato a nessun progetto Supabase** (serve conferma dell'utente) |
| R5 Design system e shell | **Parte 1 fatta e su staging** (token con 3 palette, 8 componenti, shell adattiva, impostazioni, style guide, e2e); restano componenti di dominio (QuantityField, ProposalReview, grafici) e icone definitive; la ricerca Ctrl+K (`/go`) è fatta |
| R4b Client di sync | **Fatto, in verifica** — `packages/sync` integrato (94 test, invarianti del simulatore contro il client reale); collegato all'app il 27/10 (account, primo collegamento, indicatore, backup) — in attesa di collaudo con un utente reale su dev |
| **V0.5 Alpha** | **Priorità dell'utente dal 28/10** (prima della Beta): perimetro e percorso critico sopra; parti pure di OFF, intervals.icu e importatore in corso |
| R6–R16 | Da fare (parti del dominio già fatte dall'altra sessione: vedi le sue prenotazioni) |
| **Beta (B1–B5)** | **Priorità assoluta dell'utente dal 27/10**: da organizzare in fette; nessuna fetta ancora completata |
