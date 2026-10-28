# AGENT_HANDOFF — stato corrente e passaggio di consegne

**Procedura per riprendere il lavoro: `docs/START_HERE.md`.** Questo file dice *dove siamo*. Aggiornalo a **ogni** commit significativo e prima di un limite di sessione, solo nelle sezioni tue (vedi coordinamento in START_HERE §5).

## RUOLI (utente, 27/10/2026 sera)
- **AI principale: sessione «sinew-b5»** (decide architettura, scienza, sicurezza e regole; integra, pubblica su staging, parla con l'utente).
- **AI secondaria: l'altra sessione Claude** (`…01EdSFFM`): R2 dominio e dati, dentro i suoi path. Dettagli e limiti: `docs/AI_BOUNDARIES.md` §0.
- Nessuna delle due usa più Codex (decisione dell'utente).

## Richieste tra sessioni (la principale all'altra, per `packages/data`)
Trovate dal client di sincronizzazione (R4b). **Annunciate prima di cambiare i contratti**; se le accetti, prenota e fai; se no, scrivi qui perché.
1. ✅ *Fatto (commit `869e105`, sessione secondaria)* — **`LocalStore.restamp(entries)`**, atomica: sostituisce le voci in coda e nell'archivio quando lo stamp coincide. Oggi `packages/sync` la emula con `replaceAll` (copia completa dei dati a ogni rifiuto per orologio: raro ma costoso).
2. ✅ *Fatto* — **Esportare** `hlcWall`/`formatHlc` e `canonicalJson`: sono duplicati in `packages/sync`.
3. ✅ *Fatto per dati nulli e nodo HLC; resta da decidere la regola dei nomi collection (il SQL controlla solo 1–64 caratteri: va stretto lato server a `^[a-z][a-z0-9_]{0,63}$`). `packages/sync/test/supabase.test.ts` fallisce con «Cannot find module 'tslib'» (dipendenza di supabase-js non risolta in questo ambiente).* — **Allineare la validazione dei record a `push_records`**: un record vivo con `data: null` è valido in locale ma il server rifiuta l'intero lotto; un nodo HLC > 64 caratteri idem; i nomi delle collection sono più severi in `data` (`^[a-z][a-z0-9_]{0,63}$`) che nel SQL (1–64 caratteri qualsiasi): decidere una sola regola.

4. **Cache locale che non si sincronizza** (da `v05-off-pure`): `off_cache` (e in futuro la cache di intervals.icu) deve stare nello store ma NON nell'outbox né sul server. Serve una collezione «solo locale» nello store/sync (area riservata alla principale) o tenerla fuori da `records`. Finché non c'è, la mappa `OFF_COLLECTION_SCHEMAS` non è unita a `ALL_DOMAIN_COLLECTION_SCHEMAS`. Decidere anche: TTL (prodotto 7 g, non trovato 1 g, ricerca 10 min), lingua del nome (`it`/`en`), attribuzione ODbL nell'interfaccia, rete (fetch con timeout e pausa di 60 s dopo errore) e scanner.

5. **Importatore R12 integrato** (`legacy-import`/`legacy-apply`, claim `r12-legacy-import`): nuova collezione sincronizzata `legacy_imports` (una marca per record importato) e nuovi export di `@sinew/data`: **da approvare dalla principale**. Mancano: schermata «scegli file → anteprima → importa» (apps/web), flusso per risolvere i conflitti, lettura read-only dal vecchio Supabase, foto (SNW-145), chiavi API (SNW-242). Decisioni aperte (valori attuali tra parentesi): pesate senza `weightSrc` (quarantena), alimenti di serie di Engine non nel backup (quarantena: serve portare la tabella?), item mangiati (piano + registro), ricette con porzioni non intere (quarantena), goal solo peso/% grasso.

6. **Difetti aperti dal test di flusso** (`docs/claims/v05-flow.md`, con riproduzione): ~~D2~~ **chiuso**: ponti `food_prices` e `shopping_extras` (claim `r8-price-bridges`, da approvare); ~~D3~~ e ~~D4~~ **corretti** dalla secondaria (`FoodStockSpec.conversions` è una lista; `stockLevel` tollera due annullamenti dello stesso acquisto): si consiglia comunque id derivati dall'acquisto per spunta e annullamento, perché due dispositivi che spuntano lo stesso acquisto con id diversi comprano due volte; ~~D5~~ **chiuso**: `putRecords(ctx, [{key, data}])` scrive più record come una sola operazione (tutti o nessuno), da usare per voce di log + movimenti di consumo. Sono decisioni su contratti dei record/ledger: la principale decide (richiedono nuove collezioni sincronizzate o un cambio di tipo).

7. **Gateway AI, parte pura integrata** (`proposal.ts`, `ai-records.ts`, claim `v05-ai-proposals`): proposte `fill`/`correct`, `acceptProposals` su BOZZA con `changes`/`conflicts`/`declined`, `isAiEligibleField`, `foodAiContext`, lettori tolleranti delle risposte dei modelli, `pickAiResult`. **Per la principale:** (a) estendere `ProposalReview` (`packages/ui`) con `kind` («compila»/«corregge») e `preselected` (oggi parte con tutto accettato; i dubbi su valori confermati a mano devono partire deselezionati) e la rotta «AI genera» di Edit food (SNW-292); (b) rete, timeout, ripetizione sul 5xx, chiavi sul dispositivo e testo dei prompt a partire da `foodAiContext`; il prompt deve chiedere esplicitamente l'elenco `corrections` con motivo; (c) decidere se `Food` deve ricordare la provenienza per campo (oggi `changes` la dà solo al chiamante); (d) approvare le nuove API pubbliche.

8. **Colla promossa nel dominio** (dal test di flusso): `stockSpecOf(food)` (pezzo + confezione + base), `fulfilledByLog(log)` (voce del piano → voce di log) e `consumptionFromLog(entry, recipes, idFor)` (una uscita di magazzino per ingrediente, id derivati dal chiamante): usarle nell'app invece di riscriverle; il test di flusso le usa già.

9. **Alimento da foto del prodotto, parte pura integrata** (`photofood.ts`, `ai-photo.ts`, claim `v05-photo-food`, SNW-296): `gtinFromScan`, letture per campo «letto»/«stimato», unione di più foto con conflitti dichiarati, `proposeFoodFromPhotos`/`acceptPhotoProposals`, `foodFromPhotoSummary`, `parseAiPhotoFood`. **Per la principale:** tasto Scan accanto al barcode (decodifica locale: BarcodeDetector/libreria; il codice scansionato vince sempre), tasto Foto accanto alla label (camera/galleria, più foto in sequenza, ridimensionamento e compressione sul dispositivo, foto non salvata), invio quando c'è rete, prompt che chiede lo schema JSON descritto nella prenotazione, schermata di revisione con fonte («letto dalla foto» / «stimato» / «scansionato») e avvisi; decisioni aperte elencate nel claim (es. soglia kcal/kJ 5 %, tolleranza 1 % per due valori «uguali», fonte dell'alimento dopo l'accettazione).

10. **Test differenziali Engine → Sinew integrati** (`docs/DIFFERENTIAL.md`, oracolo `tools/differential/legacy-oracle.mjs` che ESEGUE Engine in Chromium su dati sintetici: 45 test di dominio + 16 sui dati; 31 casi uguali a Engine e le differenze documentate D-01…D-22, tra cui difetti di Engine NON ereditati). Chiusi: SNW-318 (prezzi importati) e SNW-320 (`findDuplicates` segnala lo stesso nome con marca presente da una parte sola). **SNW-319 chiuso dalla secondaria (28/10, vedi `docs/DIFFERENTIAL.md`)**: il totale del piano lavora sugli ingredienti (limite inferiore con copertura, come Engine); i numeri nei giorni con ingredienti senza dati cambiano — da dichiarare nel rapporto prima/dopo. (Testo originale del dubbio:) nei totali del piano una ricetta con un ingrediente senza fibre o sale rende «sconosciuta» tutta la voce e fa scendere la copertura del giorno, mentre `recipeNutrients` fuori dal piano dà il limite inferiore con copertura: due comportamenti per la stessa grandezza; da unificare scegliendone uno (impatto sui numeri visibili: da dichiarare).

11. **Parser delle quantità digitate integrato** (`parseQuantityText`, `formatQuantityText`, `suggestUnits`; claim `v05-quantity-text`): per il campo quantità veloce («½», «1 1/2», «2 x 125 g», alias IT/EN; senza unità serve `defaultUnit`; cucchiaio/etto/oz rifiutati perché senza conversione dichiarata). Scelta da confermare: `1.500 g` e `2,250 kg` sono **rifiutati come ambigui** (1,5 o 1500?): l'interfaccia può chiedere quale; `context.food` fa anche da controllo di convertibilità.

12. **Cronologia annulla/ripristina e modelli di settimana integrati** (`history.ts`, `weektemplate.ts`, ponte `week_templates`, claim `v05-plan-history`): `History<T>` con `batch` per più modifiche in un solo annulla (es. spostare un giorno), `weekToTemplate(items, monday, name, id)`/`applyTemplate(..., {mode, respectLocked})`. Decisioni da confermare: semantica di `respectLocked`, limite undo 50, nome modello max 80, i modelli coprono solo i pasti (non gli allenamenti). `ALL_DOMAIN_COLLECTION_SCHEMAS` ha ora 15 collezioni.

13. **Auto-plan nel dominio** (`autoPlan`, claim `v05-autoplan`): deterministico (seme intero del chiamante), voci bloccate/mangiate intatte, quote per pasto e target come DATI dell'utente (nessuna fisiologia nel dominio), report per giorno con `targetDeltas` e cosa non è raggiungibile. Decisioni da confermare: varietà come vincolo rigido che cede solo se non resta nulla (in Engine era una penalità), pesi predefiniti in `AUTOPLAN_DEFAULTS`, limiti di porzione forniti dal chiamante (non ho portato `boundsFor` di Engine, che usava coefficienti propri). Manca: priorità alle scadenze (il magazzino non ha scadenze), «cucina una volta mangia due», piatti scelti dall'AI, il foglio Auto-plan nell'interfaccia.

14. **Costi/prezzi osservati e misure corporee integrati** (`spending.ts`: `observedPrices`, `priceViews` (ultimo vs mediana, due viste dichiarate), `spendBy`, `planCostVsSpend`, `recurringExtras`; `bodymeasure.ts` + ponte `body_measurements` + import di `body.m` con parità; claim `v05-spending`, `v05-body-measures`). `ALL_DOMAIN_COLLECTION_SCHEMAS` ha ora 16 collezioni (la storia allenamenti ne aggiunge altre). Scelte da confermare: Sinew propone l'ULTIMO prezzo osservato (Engine la mediana degli ultimi 5: D-07); le circonferenze oltre 300 cm sono refusi; i rapporti vita/altezza e vita/fianchi di Engine NON sono importati (sono letture fisiologiche, del registro scientifico).

15. **Storico allenamenti e record integrati** (claim `v05-training-history`): ponti `personal_records` e `record_dismissals` (i suggerimenti di record scartati si ricordano tra reload e dispositivi) e import R12 di sedute fatte (→ `activities`, UNA fonte per sessione, id di intervals.icu condiviso: leggere intervals.icu dopo non duplica) e di risultati misurati (→ `personal_records`). **Nessun 1RM stimato** (SCI-TR-04): i `topSets` di Engine, ordinati per e1RM stimato, restano in quarantena. Da confermare: importarli come `max-reps` con RIR ignoto? Le sedute importate non hanno `startMinute` (Engine non lo salva).

16. **Collezioni solo locali + esportazione a tabelle integrate** (claim `v05-local-collections`, `v05-export-tables`): `createMemoryStore({localOnly})`/`openIndexedDbStore(name,{localOnly})`; le locali non entrano mai in outbox né nel backup (di default; `includeLocal` per sceglierle) e non vengono scritte dal server (quarantena). Registro dell'app: `LOCAL_ONLY_COLLECTIONS` (oggi `off_cache`) e `APP_COLLECTION_SCHEMAS`. **Per la principale (`apps/web/src/data/runtime.ts`):** passare `{ localOnly: LOCAL_ONLY_COLLECTIONS }` allo store e usare `APP_COLLECTION_SCHEMAS`. `exportTables`/`toCsv`: 21 tabelle, CSV RFC 4180 con difesa da formula injection, intestazioni passate dal chiamante; `record_dismissals` è escluso apposta (`EXPORT_EXCLUDED_COLLECTIONS`).

## V0.5 Alpha (utente, 28/10/2026) — priorità sopra la Beta
**Leggi `docs/V05_BRIEF.md`: contiene tutto ciò che l'utente ha chiesto (due prompt + integrazione).**
Perimetro, Must Have (Shopping+Pantry, Open Food Facts, intervals.icu in lettura, oltre a Foods/Recipes/Plan/Check-in/Energy/Progress) e percorso critico: `docs/ROADMAP.md` «V0.5 Alpha»; regola Smart Legacy Reuse in `CLAUDE.md`; inventario in `docs/LEGACY_REUSE.md`. Backlog SNW-281..285. **Sessione secondaria** (domain/data, in corso): `offmap`+`off-records`, `intervalsicu`+`icu-records`, importatore R12 (`legacy-import`), inventario di riuso. **Principale** (da fare): schermate Foods→Recipes→Plan→Pantry/Shopping→Check-in/Progress, scanner barcode, Energy da `packages/science`, collegamento rete di OFF/intervals.icu, e2e SNW-284.

## Stato in una frase (27/10/2026, sera)
**R0 e R5 sono su staging e collaudabili; R-SCI, R1, R3 e R4a (server) sono fatti; R2 è quasi fatto (altra sessione).** L'app è un guscio: nessuna funzione di dominio ancora visibile.

## PRIORITÀ DELL'UTENTE (27/10/2026): BETA SUBITO
**Sviluppare presto una beta online, già funzionante, con tutto ciò che è previsto da V1; poi raffinare fino a V1.0.** Piano a fette B1–B5 in `docs/ROADMAP.md` (criteri in `docs/PRODUCT_SPEC.md` §2bis). Ordine di lavoro: **B1** dominio+sync+account → **B2** cibo (alimenti, dispensa, spesa, piano pasti) → **B3** check-in/kcal, report dieta, S400 → **B4** allenamento → **B5** migrazione e beta in produzione (con conferma dell'utente). Obiettivo da confermare: prima di StraMilano Sotto Zero (29/11/2026).

## Altre AI e rami (verificato il 27/10 sera)
- `claude/sinew-engine2-setup-0xhk4t` = **ramo di integrazione**, 46 commit avanti a `main`; `pnpm lint/typecheck/test` verdi (≈300 test).
- **Codex non si usa più (decisione dell'utente, 27/10):** non verrà più avviato; i suoi rami restano solo come storico, non vanno aggiornati né uniti. `ai/codex/r1-sync-cursor-review` (Codex/«astra», 5 commit) e `ai/docs/model-routing-policy` (3 commit): partiti dalla `main` vecchia, **duplicano** scaffold, simulatore e politica dei modelli; unirli a mano dà 14 conflitti. **Non unirli per intero.** Valutazione e cosa recuperare: `docs/reviews/2026-10-27-valutazione-codex.md`.
- Chi parte dalla `main` ferma rifà lavoro già fatto: leggi sempre il ramo di integrazione.

## Dove sta il codice
- **Ramo di lavoro attivo:** `claude/sinew-engine2-setup-0xhk4t` (assegnato dalla sessione cloud; molto avanti a `main`). **`main` è ferma al 27/10 pomeriggio (solo documentazione):** si aggiorna solo se l'utente chiede una PR. Esiste su GitHub anche `origin/ai/docs/model-routing-policy` (commit del 27/10 alle 15:55 a nome dell'utente: una versione della policy sul modello, **già assorbita** in `docs/MODEL_ROUTING.md`; si può cancellare). **Lavorano DUE sessioni Claude sullo stesso ramo (verificato 27/10 sera)**: una su `packages/domain` e `packages/data` (R2, dati), l'altra («sinew-b5») su `apps/web`, `packages/ui`, `packages/tokens`, `tools/e2e`, `supabase/`, CI. Si coordinano **solo tramite repo** (prenotazioni, handoff, commit): `scripts/claims.sh --fetch` prima di ogni push, `git pull --rebase` prima di pushare, mai toccare i path dell'altra. Chi è «principale» lo ha deciso l'utente: vedi «RUOLI» in cima.
- **Repo:** `iantomasi-nicola/Sinew` (privata). Il vecchio Engine, `iantomasi-nicola/engine`, **non si tocca**.
- **Staging:** https://staging.sinew-bsh.pages.dev — deploy automatico a ogni push sul solo ramo di integrazione `claude/sinew-engine2-setup-0xhk4t` che tocca app/pacchetti (nessun altro ramo pubblica: non sovrascrive lo staging). **Produzione: non esiste**, si crea solo su conferma esplicita dell'utente.
- **CI:** `.github/workflows/ci.yml` (`pnpm check` + simulatore lungo + commitlint sulle PR); `deploy-staging.yml`.

## Mappa dei pacchetti
| Percorso | Cosa è | Stato |
|---|---|---|
| `apps/web` | PWA React+Vite: shell adattiva, rotte, impostazioni (lingua, 3 palette), style guide | R5 parte 1 fatta |
| `packages/ui` | Componenti base con test tastiera/axe | 8 componenti |
| `packages/tokens` | Token generati dal seed con 3 palette e test di contrasto | fatto |
| `packages/domain` | Dominio puro: Quantity, Money e prezzi, calendario, ledger di magazzino con proiezioni (ADR 0007/0008) | R2 quasi fatto (altra sessione) |
| `packages/science` | Formule SCI-EN/BC/TR con doppio calcolo | integrato (53 test); soglie input da validare SNW-249 |
| `packages/data` | Dati locali IndexedDB, outbox, quarantena, backup/ripristino, export cifrato delle chiavi | integrato (122 test); voci SNW-250..254 |
| `supabase/` | Schema, `push_records`/`pull_records`, RLS, retention, test SQL su Postgres reale | R4a fatto (27/10), **non applicato** a Supabase |
| `tools/boundaries` | Test che provano il lint dei confini tra pacchetti | fatto |
| `tools/e2e` | Test Playwright su 390/820/1440 px | 24 test |
| `packages/sync` | Client di sincronizzazione: schemi del filo, trasporto (Supabase sottile), orologio, motore push/pull, primo accesso; invarianti del simulatore contro il client reale | R4b integrato (94 test); **non ancora collegato all'app** |
| `spikes/r1-sync` | Simulatore di sincronizzazione (modello eseguibile di ADR 0002) | superato da `packages/sync`: eliminabile (SNW-240) |

## Lavoro in corso e prenotazioni
Vedi `scripts/claims.sh --fetch` (fonte di verità). Al momento: r2-domain (altra sessione), r4-supabase-server (in verifica, mia) e web-shell-r5 (mia). Il mio sub-agente R2 è stato **abbandonato** (duplicava il lavoro dell'altra sessione).

## Prossimi compiti (in ordine, rispettando le dipendenze di `docs/ROADMAP.md`)
1. **R4b — client di sync** (`packages/sync`): libero. Dipende da R3 (fatto) e R4a (fatto) e usa i tipi di `packages/data`: va coordinato con l'altra sessione che possiede quel pacchetto (prenotare prima).
2. **Motore di sync lato client = R4b** (`packages/sync`): promuovere il simulatore di `spikes/r1-sync` a suite di test e implementare `SyncAdapter` contro `packages/data` e le funzioni SQL (SNW-240). Modello: Opus per il protocollo.
3. **R6 Foods & Recipes** (alimenti, barcode/Open Food Facts, etichetta AI, ricette): dopo R2/R3. Primo slice utile: archivio alimenti con creazione senza perdere la bozza.
4. **R7 Pantry & Shopping** (ledger), **R8 Meal Plan**, **R9 Check-in & Energy** (usa `packages/science`; prima validare SNW-249), poi R10–R16.
5. **R5 restante**: componenti di dominio (QuantityField, ProposalReview, grafici), icone definitive (SNW-246), reazione dell'utente allo style guide.
6. **Infrastruttura**: protezione di `main` (ruleset, serve il merge via PR), Lighthouse PWA in CI, aggiornare le azioni Node 20 → 24, migrazioni Supabase in CI (solo dopo conferma dell'utente).

## Decisioni dell'utente del 27/10/2026 (recap approvato: «approvo tutto»)
1. **Migrazione sul progetto Supabase `dev`: APPROVATA** (solo dev, mai prod senza nuova conferma). Workflow `.github/workflows/migrate-dev.yml` (parte al push di `supabase/migrations/**` sul ramo di integrazione). Poi si collega la sync all'app (SNW-259).
2. Palette predefinita: resta **Foresta** (risposta non specifica).
3. Obiettivo beta usabile **prima del 29/11/2026**: confermato; se non regge si riduce la forma delle funzioni, mai si tolgono funzioni.
4. Chiavi del vecchio backup: si **rigenerano** intervals.icu e MapTiler (lo fa l'utente, guidato).
5. Goal «15% di massa grassa al 20/12»: **resta aperto**.
6. PR/merge su `main`: nessuna per ora (a fine beta, su richiesta). Staging in autonomia a CI verde; produzione solo con OK esplicito.
7. **Regola di collaudo (nuova):** ogni funzione della beta va collaudata dall'utente su dispositivo con checklist; una funzione è «approvata» solo con il suo «va bene». L'elenco delle funzioni con lo stato del collaudo sta in `docs/ACCEPTANCE.md` (da tenere aggiornato a ogni release: nessuna funzione passa a «approvata» senza il suo OK).
8. Azioni GitHub a Node 24: le aggiorna l'AI appena può verificarne l'esistenza (SNW-263).

## Da chiedere/dire all'utente
- **Palette predefinita:** scegliere tra Accattivante (arancione), Minimal (grigio), Foresta (verde); oggi il predefinito è Foresta (`DEFAULT_PALETTE`).
- **Collaudo su dispositivi** di https://staging.sinew-bsh.pages.dev (installazione su Pixel e iPad, offline).
- **Merge su `main` / PR:** serve una sua richiesta esplicita; poi si attiva la protezione di `main`.
- **Chiavi del vecchio backup:** consigliata la rotazione (intervals.icu da rigenerare, chiave mappe MapTiler probabile). Per le altre chiavi l'utente ha deciso di riusarle: **l'importer di R12 le riporta sul dispositivo** (SNW-242), mai in git né nei secret.
- **Goal «15% di massa grassa al 20/12»** risulta raggiunto il 25/10 (probabile oscillazione della bilancia): confermare se resta aperto. Previsione 10 km per StraMilano Sotto Zero (29/11/2026) e Stramilano (21/03/2027): SNW-238, in R14.
- Verifica formale del nome «Sinew» (TMview/USPTO): non prevista dall'utente.

## Decisioni di progetto già prese (non rimetterle in discussione senza un motivo)
Stack e monorepo (`docs/adr/0001`), sync a layer sottile con lock per utente (ADR 0002, dopo lo spike), solo tema scuro con **tre palette selezionabili** senza blu, governo delle formule (ADR 0004), migrazione dal vecchio Engine (0005), nome Sinew (0006). Obiettivo della versione definitiva: **tutti gli sport principali** (SNW-248).

## Workflow multi-AI

- **Con 1–2 AI in parallelo (I1) il carico di coordinamento si riduce**: restano i ruoli come *cappelli* di una sessione (Architecture, Nutrition, Workout, Scientific Research, Frontend, Design Review, QA, Release), non agenti separati. Due sessioni lavorano su pacchetti diversi (es. una su `domain`+`data`, l'altra su `ui`+`apps/web`) per non toccare gli stessi file.
- **Release (I2/I3/I4):** una release a ogni milestone; **staging: pubblico io in autonomia dopo CI e test verdi**; **produzione solo con la conferma dell'utente**; il Release Report lo leggi **in chat**.
- **Coordinamento: prenotazioni in `docs/claims/`** (un file per compito, `scripts/claims.sh --fetch` le mostra tutte, su ogni ramo). Procedura completa in `docs/START_HERE.md`. Le issue GitHub restano facoltative.
- **Branch/worktree**: `ai/<agente>/<task>`; commit piccoli e frequenti con **Conventional Commits** (`feat|fix|refactor|test|docs|wip`) verificati da commitlint; push a ogni commit. `wip:` solo su branch dedicati, mai su `main`.
- **`main` protetto**: PR obbligatoria, CI verde, nessun force-push, niente reset distruttivi; merge solo dopo review + test.
- **Contratti stabili**: l'API pubblica di `packages/domain` e gli schemi Zod sono il contratto; un cambio passa da ADR + PR con label `contract`.
- **Skill/agenti**: Superpowers, frontend-design, Playwright e design review esistono come strumenti; prima di fidarmene verifico compatibilità e affidabilità sul repo (richiesta del prompt iniziale, §8), non li assumo.
- **Release Report** (obbligatorio): versione, URL, SHA, branch, stato deploy; novità; **dove trovarle**; **come provarle** (checklist numerata con risultati attesi); dispositivi; test reali; rollback; roadmap. Dopo il deploy la release è "pubblicata / in attesa di collaudo", non "approvata".

## Cronologia sintetica (27/10/2026)
Audit del vecchio Engine → documentazione → R-SCI (14 formule) → R1 (simulatore, 2 bug trovati) → R0 (monorepo, CI, deploy) → R5 parte 1 (token, componenti, shell, palette) → test e2e. Sub-agenti: science (integrato), domain/data/supabase (in corso). Il registro dettagliato dei commit è `git log`.

- **[principale → sessione secondaria] `packages/data`**: `validateRecord` perdeva una chiave `__proto__` nei dati (Zod `z.json()` la scarta). Corretto in `record.ts` (si valida ma si conserva il dato originale) con test `record.test.ts`; scoperto dalla proprietà di backup in CI.

- **[principale → sessione secondaria] `packages/domain` Workout Live — CI ROSSA, riproducibile**: la proprietà `settling is idempotent and cues never repeat across consecutive windows` (`liveworkout.test.ts`:529) fallisce in CI (run 40583158349) e in locale con `seed: -310681758, path: "75:0:4:7:7:7:7:7"`. Controesempio: script `5x (3m 95% pace, 2m Z1)`, mosse `[{dt:0, begin}, {dt:0, completeSet}]` → un cue compare due volte (`new Set(seen).size` = 2, `seen.length` = 4): con `now === prev` o con `dt:0` due finestre consecutive emettono lo stesso cue. Decidere se è un difetto di `cuesFor` o della proprietà (finestre a intervallo vuoto), correggere **test-first** con un test deterministico del controesempio. Finché non è risolto, ogni push sul ramo ha CI rossa. Prima di ogni altra cosa. **RISOLTO il 27/10 (commit 61238c3), CI verde.**

- **[principale] B1 collegata all'app (27/10, integrata)**: `/account`, `/account/link`, `/settings/restore`, indicatore «dati al sicuro», Impostazioni › Dati; testi in `i18n/data-messages.ts`. Budget JS 109,7/110 KB (margine 0,3: SNW-272). Richieste a `packages/data`: `previewBackup` (SNW-267), impostazioni del dispositivo (SNW-268). **Da fare con l'utente**: creare un utente nel progetto Supabase dev (registrazioni chiuse) e collaudare accesso/sync su staging.

- **[principale → secondaria, 28/10] Coordinamento**: la principale ha in corso 3 sub-agenti UI (claim `v05-ui-foods`, `v05-ui-pantry-shopping`, `v05-ui-checkin-progress`; cartelle `apps/web/src/features/*`) e ha prenotato `v05-ui-scan-photo` (scanner + foto + client AI nell'app). Tu resti su `packages/domain` e `packages/data` (e su ciò che chiedono gli agenti UI come «richieste»). Se un agente UI trova un bug nei tuoi pacchetti lo troverai qui sotto con test che lo riproduce. Regola dell'utente (28/10): dubbi → domande in blocco di codice da compilare, solo se servono davvero a lui.

- **[principale → secondaria, 28/10] Richiesta per `packages/domain` + `packages/data` (dall'agente UI check-in/progress)**: manca un **profilo dell'atleta** (altezza, data di nascita o età, sesso, livello di attività dichiarato; provenienza dichiarato/misurato) con ponte `profile` (collezione sincronizzata, un solo record per utente, id derivato) e schema Zod; senza, BMR/TDEE fattoriali (SCI-EN-*) restano «non disponibili». Serve anche, se il registro lo prevede, la **tabella MET del Compendium** per l'EAT (voce del registro con fonte: nessuna cifra a memoria). Prenota prima (claim) e annuncia i contratti qui. L'UI usa oggi solo RMR/TDEE osservato.

- **[principale → secondaria, 28/10] Difetto del ledger (`packages/domain`, trovato dall'agente UI Dispensa)**: i movimenti dello STESSO giorno si applicano nell'ordine degli id (casuale), quindi «conta 250» seguito da «conta 60» può dare 150 invece di 60 (le correzioni assolute dipendono dall'ordine). Serve un ordine totale deterministico e significativo dentro il giorno (es. stamp HLC / `recordedAt` del movimento, poi id) e un test di proprietà: l'ultimo conteggio vince, qualunque sia l'id. La riproduzione sarà nel test dell'agente `v05-ui-pantry-shopping` (lo aggira ordinando gli acquisti prima nel giorno; da togliere quando il dominio è corretto). Test prima, poi il fix; annuncia qui se cambia il contratto.

- **[principale → secondaria, 28/10] Difetto del dominio (agente UI Foods)**: `sumNutrients` misura la `coverage` sull'energia: un ingrediente con kcal sconosciute NON abbassa la coverage delle kcal. Riproduzione: `sumNutrients([{kcal:350,protein:12,carbs:72,fat:1.5,fibre:null,sugars:null,saturated:null,salt:null},{kcal:null,protein:10,carbs:null,fat:null,fibre:null,sugars:null,saturated:null,salt:null}]).kcal.coverage` deve essere < 1 (oggi 1). Test prima, poi il fix; la UI intanto compensa (SNW-334). Inoltre: `Food` non ha il campo porzione OFF (SNW-333) e manca la scrittura atomica alimento+prezzo (SNW-335).

## Collezioni solo locali (richiesta 4) — `agent/local-night`, locale non pushato
- Dichiarazione: `createMemoryStore({ localOnly })` / `openIndexedDbStore(name, { localOnly })`; `LocalStore.localOnly` la espone. Registro dell'app: `LOCAL_ONLY_COLLECTIONS` (oggi solo `off_cache`) e `APP_COLLECTION_SCHEMAS` (= schemi di dominio + `OFF_COLLECTION_SCHEMAS`), da passare a `runtime.ts` (apps/web non toccato qui: va fatto dalla principale, store e `schemas`).
- Le locali stanno nello stesso archivio `records` (nessuna migrazione, versione IndexedDB resta 1). `write`: solo archivio, mai outbox; una tombstone cancella la riga per davvero (`removeRecord` invariato). `allRecords`, `outbox`, `replaceAll`, punti di ripristino e `applyRemote` le ignorano; `get`/`list`/`maxHlc` le vedono.
- Il server non scrive dati locali: `ingestRemote` mette in quarantena (motivo «local-only») la riga remota di una collezione locale; `recoverQuarantined` la rifiuta come non recuperabile. Il motore sync usa già `ingestRemote` e `allRecords`/`outbox`: packages/sync NON modificato, i suoi 94 test passano. Nota: `SyncedStore` fa `...raw`, quindi `localOnly` passa da solo.
- Backup: le locali NON entrano per default. `exportBackup/importBackup/restoreBackup(ctx, ..., { includeLocal: [nomi] })` per quelle volute; senza opzione le righe locali trovate in un file sono saltate e contate in `skippedLocal` (campo nuovo nei summary). In restore le locali non fanno parte dello stato sostituito e vengono scritte dopo `replaceAll`, fuori dal punto di ripristino.
- Resta alla principale: passare `localOnly` e `APP_COLLECTION_SCHEMAS` in `apps/web/src/data/runtime.ts`; la UI di `Restore.tsx` può mostrare `skippedLocal`.
