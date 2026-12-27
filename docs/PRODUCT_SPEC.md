# PRODUCT_SPEC — visione e requisiti di Sinew

Ultimo aggiornamento: 27/10/2026. Il backlog completo, con un ID per ogni requisito, è in `docs/LEGACY_MAP.csv` (importato dal vecchio Engine) e si estende con le nuove richieste.

## Visione
Un'applicazione premium per fitness e lifestyle a 360°, nutrizione e performance atletica, pensata per un atleta professionista e intuitiva anche per gli amatori. Un unico motore collega alimenti, ricette, piano pasti, dispensa, spesa, check-in, energia, composizione corporea e allenamenti. Funziona offline, si sincronizza tra dispositivi, mostra sempre la provenienza dei numeri (misurato / derivato / stimato) e non promette precisioni che la scienza non giustifica.

## Utenti e contesto
- Oggi: uso personale dell'autore (atleta ibrido: corsa e calisthenics, a volte calcio a 5, ciclismo, nuoto). Multi-account predisposto, registrazioni chiuse (inviti).
- Dispositivi: Pixel 9a, iPad Air 4, PC Fedora. Interfaccia italiano + inglese, unità metriche, solo tema scuro.
- Costo infrastrutturale obiettivo: 0 € (tier gratuiti); l'AI usa le chiavi dell'utente (provider di default: Gemini Flash), tenute solo sul dispositivo.
- Eventi noti: **Sottozero** (fine novembre 2026) e **Stramilano** (marzo 2027): distanze da confermare.

## 1. Principi non negoziabili

1. **Un dominio, un motore, tipi che impediscono gli errori già visti**: quantità con unità, soldi in centesimi con valuta, `null ≠ 0`, ogni numero con provenienza (misurato / derivato / stimato).
2. **Local-first**: l'app funziona offline dal database locale; il cloud è replica e backup, mai la fonte da cui dipende l'avvio.
3. **Ogni schermata e ogni foglio è un URL.** Indietro è quello del browser: elimina alla radice la classe di bug L202/M19.
4. **Niente HTML a stringhe, niente wrapper, niente `!important`**: componenti React tipizzati, CSS con `@layer`, lint che lo vieta.
5. **Ogni dato che entra (rete, backup, AI, BLE) passa da uno schema** (Zod) e, se invalido, viene messo in quarantena con un messaggio — mai pagina bianca.
6. **Formule: nessuna senza fonte da gold standard, test numerico indipendente, versione e interruttore; le sceglie l'AI col processo di `docs/SCIENTIFIC_METHODS.md` e ne rende conto all'utente a ogni release** (decisione H4 del 27/10).
7. **Aprire l'app meno** (G6): cattura passiva dei dati, precompilazione dalle abitudini, conferme a un tocco, niente schermate intermedie. Ogni funzione ha un *costo di apertura* dichiarato.

## 2. Definizione di V1.0 — Athlete Essentials

V1 è "usabile ogni giorno", non un MVP. Contenuto (dettaglio funzione per funzione in `docs/LEGACY_AUDIT.md`, §4):

- **Fondazioni**: PWA installabile, offline-first, sync multi-dispositivo con gestione conflitti, backup/ripristino/esporta, auth multi-account su Supabase, IT/EN, tema scuro unico, design system proprietario.
- **Nutrition Core**: alimenti, barcode + Open Food Facts, etichetta con AI, stima dal titolo, ricette (scaling, costi, snapshot), **prezzo medio stimato con AI** con provenienza e conferma, import ricetta da foto/testo.
- **Training core** (da G1): record e massimali, zone di corsa, goal, planner allenamenti (sposta/cambia), editor e comprensione degli script intervals con anteprima grafica, report e abitudini, costo degli alimenti.
- **Meal Plan**: giorno e settimana (desktop eccellente: drag & drop, tastiera, copia/incolla, sposta/duplica/scambia/blocca, undo/redo), target, macro, costi, modelli di settimana, auto-plan.
- **Shopping & Pantry**: motore unico a ledger; lista con finestre; acquisti; consumi; quantità a confezioni; previsione.
- **Check-in & Energy**: peso/composizione/trend, profilo, BMR/RMR, TDEE (NEAT, EAT, TEF), calibrazione v2, spiegazione dei calcoli, intervals.icu in lettura (attività fatte/da fare, grafici di anteprima dai tuoi script, nessun doppio conteggio).
- **S400**: BLE (Chrome/Android) + fallback manuale e via Vitals/intervals.icu, dati grezzi, equazione sperimentale spenta di default, condivisione PNG 9:16 e testo.
- **Workout Live** semplificato e riprogettato; volumi suoni/voce separati; pausa/ripresa/salvataggio/terminazione corretti; **niente contaflessioni**.
- **AI**: gateway unico con fallback e validazione; le azioni che cambiano dati passano da una schermata di conferma.
- **Migrazione** dal vecchio Engine (file di backup + foto), ripetibile e reversibile.

**Obiettivo della versione definitiva (utente, 27/10/2026): supportare in generale tutti gli sport principali**, non solo quelli di V1 (backlog SNW-248). Per questo il modello sport resta generico fin da V1 (distanza, durata, FC, RPE, MET dal Compendium) e le metriche dedicate si aggiungono sport per sport, versione per versione.

## 2bis. Beta prima, poi V1.0 definitiva (decisione dell'utente, 27/10/2026)

**Una prima versione beta va sviluppata in modo tempestivo e messa online il prima possibile, già funzionante. La beta deve già contenere TUTTO ciò che è previsto da V1.** Dopo la beta seguono raffinazioni (qualità, rifiniture, prestazioni, casi limite) fino alla **V1.0 definitiva**. La beta non è un MVP ridotto: è V1 *completa nelle funzioni*, ma *non ancora rifinita*.

**Cosa significa «beta» (criteri di ingresso):**
1. **Completa**: ogni funzione di V1 (§2: tutte le righe `K`/`S` di `docs/LEGACY_MAP.csv` con milestone fino a R16, R13 esclusa) esiste ed è usabile **dall'inizio alla fine** (interfaccia, dominio, salvataggio locale, sync, test). Ogni funzione può essere nella forma *minima ma intera*, non a pezzi.
2. **Funzionante ogni giorno**: i flussi dell'utente (pianificare i pasti, check-in e conteggio kcal, report sull'andamento della dieta, allenamenti) funzionano su Pixel, iPad e PC, offline e dopo il reload.
3. **Dati al sicuro (non negoziabile, nemmeno in beta)**: sync, backup/ripristino e migrazione dal vecchio Engine con test; RLS e segreti corretti; nessuna perdita di dati nota.
4. **Scienza onesta (non negoziabile)**: solo formule del registro `docs/SCIENTIFIC_METHODS.md`, con provenienza visibile; le stime deboli (es. BIA senza riferimento) sono etichettate «beta/sperimentale».
5. **Installabile e distinguibile**: PWA installabile, indicazione «Beta» nell'app e un modo semplice per segnalare un problema; versioni `1.0.0-beta.N`.
6. `pnpm check` verde. Staging in autonomia; **la beta in produzione solo con la conferma esplicita dell'utente**.

**Cosa può aspettare la raffinazione (V1 definitiva):** hardening di R13 (budget di prestazioni al limite, Lighthouse, matrice completa dei dispositivi, revisione di sicurezza formale), rifiniture visive e di movimento, logo e icone definitivi, scorciatoie e drag & drop al massimo livello, suite di visual regression, taratura dei testi, ottimizzazione dei prompt AI, casi limite non critici.

**Regola di ordine:** si costruisce **in ampiezza per fette verticali** (vedi `docs/ROADMAP.md`), non una milestone alla volta in profondità: prima ogni funzione in forma intera e semplice, poi si approfondisce. Nuove richieste dell'utente durante la beta vanno nel backlog e **non** allargano la beta, salvo sua indicazione esplicita.

**Passaggio da beta a V1.0:** quando i criteri di uscita in `docs/ROADMAP.md` sono soddisfatti e l'utente approva.

Fuori da V1 (con versione): vedi inventario. La roadmap delle versioni sotto modifica la tabella del prompt iniziale (vedi `docs/ROADMAP.md`).

## 2ter. V0.5 Alpha, Beta, Stable (decisione dell'utente, 28/10/2026)

**V0 Foundation → V0.5 Alpha → V1 Beta → V1 Stable.** La **V0.5 Alpha** è la prima versione che l'utente usa davvero ogni giorno: affidabile sulle funzioni presenti, anche se incompleta e poco rifinita. Perimetro, percorso critico e criteri di completamento in `docs/ROADMAP.md` («V0.5 Alpha»). **Must Have, non rimandabili alla Beta:** Shopping List + Pantry (priorità massima), Open Food Facts, intervals.icu in sola lettura, oltre a Foods, Recipes, Meal Plan, Check-in, Energy e Progress. La **Beta** (§2bis) completa tutte le funzioni di V1; la **Stable** le rifinisce (R13). La V0.5 non allarga la Beta e la Beta non rimanda i Must Have.
Senza sync pronta o dopo un guasto, l'Alpha funziona in **modalità locale dichiarata** (backup/export verificati, avviso di assenza di sync tra dispositivi); nessuna sync provvisoria o bidirezionale con Engine. L'integrità dei dati prevale sulla velocità di pubblicazione.

## Decisioni dell'utente (questionario del 27/10/2026)
| Tema | Decisione |
|---|---|
| Nome | **Sinew** (inglese, breve) |
| Tema | Solo scuro; niente blu; accento come da Material Design |
| Tono | Tecnico/sobrio; riferimenti: app Google e Samsung (organizzazione, usabilità, velocità), intervals.icu (tecnico ma graficamente debole) |
| Hosting | Cloudflare Pages, sottodominio gratuito, budget 0 € |
| Dati vecchi | Migrare tutto, foto incluse; convivenza col vecchio Engine fino a quando Sinew è utilizzabile |
| Utenti | Multi-account (registrazioni chiuse) |
| Lingua e unità | Italiano + inglese; metriche |
| intervals.icu | Spostare/cambiare un workout può aggiornare anche intervals.icu, **solo con "Send to intervals.icu" esplicito e conferma** |
| intervals.icu, conflitti (Q2, 26/12/2026) | Vince, campo per campo, ciò che l'utente ha modificato in Sinew; gli altri campi seguono intervals.icu. Se lo **stesso** campo cambia anche là dopo la modifica si apre un conflitto: resta la versione dell'utente finché non sceglie in «Conflitti». Su intervals.icu non si scrive |
| intervals.icu, cancellazioni (Q3, 26/12/2026) | Una sessione cancellata là si toglie anche qui, ripristinabile per 30 giorni. Mai se la risposta è parziale, vuota o in errore, mai fuori dal periodo letto; se è modificata o collegata (scarpe, sforzo, record) diventa dell'utente e resta; oltre 10 sessioni o il 20% del periodo si chiede prima. Ogni sessione mancante viene verificata una per una |
| Formule | Le sceglie l'AI dai gold standard, con fonti e rendiconto a ogni release; vecchie formule rivalutate da zero |
| Workflow | 1–2 AI in parallelo; staging libero, produzione con conferma; release per milestone; report in chat |
| Rimossi | Batteria energetica, stima del sonno, scontrino da foto, contaflessioni |
| Semplificati | Journal, Level, Season/periodizzazione |
| Mantenuti | Workout story/PDF recap/Share profile, foto di progresso, cheat meal con stima AI |
| Scartati | Endurance Cup / Fire Set / Race circuits / ranking per stagione / consiglio di categoria: scartati dall'utente il 24/12/2026 (non più previsti, nemmeno in V2.0) |
| Da non perdere | AI che compila i campi vuoti dei food; piano pasti settimanale; food; ricette; lista spesa; magazzino; record dei massimali; zone di corsa; planner allenamenti (spostare/cambiare); comprensione e modifica degli script intervals; report; progressi del fisico; abitudini; costo degli alimenti; goal |
| Workout Live | Restano EMOM, AMRAP, circuiti, intervalli di corsa; il resto è semplificato |
| Uso quotidiano | Le 3 azioni più frequenti: pianificare i pasti, check-in e conteggio kcal, report sull'andamento della dieta. Principio: **aprire l'app meno** |
| Bilancia S400 | Funziona via BLE (il battito non è rilevato né mostrato); nessuna DXA disponibile → grasso corporeo con confidenza "bassa" dichiarata; protocollo di pesata mattutino accettato; l'autore si considera atleta ai fini delle equazioni per atleti |
| Decisioni di progetto | Affidate all'AI ("fai tutto tu"): stack, monorepo, sync (dopo spike), migrazione, Open Prices, v. `docs/adr/` |

## Registro dei cambiamenti di impostazione (27/10)

| Tema | Decisione/effetto |
|---|---|
| **Solo tema scuro**, niente blu, accent Material | Un solo tema; colori generati con *Material Color Utilities* da un seed non blu (vedi `docs/BRAND.md`) |
| **Nome inglese e breve**, niente marchio | Nuovo giro di 3 concept: Sinew, Gait, Assay (vedi `docs/BRAND.md`) |
| **H4 ribaltata:** *non* approvi più ogni formula; **le scelgo io** dai gold standard (PubMed, consensus, Compendium, riferimenti di misura) | Nuovo processo scientifico (sotto). Cambia la regola 3 del vecchio `AGENTS.md` |
| **H5:** le formule vecchie si rivalutano da zero, "più accurate possibile" | Nessuna formula viene copiata: nuova revisione sistematica (milestone **R-SCI**) |
| **G1:** record/massimali, zone di corsa, planner allenamenti con spostamento, comprensione e modifica degli script, report, progressi, abitudini, costi, goal sono "da non perdere" | **Entrano in V1** (R14–R16) |
| **G3:** batteria/sonno e scontrino AI rimossi; Journal/Level/Season semplificati; story/PDF/profilo, foto e cheat meal mantenuti | Inventario `docs/LEGACY_AUDIT.md` §0 |
| **G6:** "la apro tante volte, vorrei aprirla meno" | Nuovo principio di prodotto: ridurre le aperture (§1, punto 7) |
| **I1:** 1–2 AI in parallelo | Workflow semplificato (§10) |
| **I2/I3/I4:** staging libero, prod solo con conferma dell'utente; release a ogni milestone; report in chat | `docs/AGENT_HANDOFF.md` |
| **H1/H2:** Gemini Flash, chiavi sul dispositivo | Gateway AI con Gemini come provider di default; chiavi locali |
| **I5:** vecchio Engine online finché il nuovo non è utilizzabile | Cutover deciso dall'utente |

### Processo scientifico (sostituisce l'approvazione formula per formula)
1. Per ogni grandezza (BMR/RMR, TEF, NEAT, EAT/MET, TDEE e calibrazione su peso, composizione corporea, macro, zone di allenamento, previsione gara, 1RM) **cerco** meta-analisi, revisioni sistematiche, consensus e i metodi di riferimento (calorimetria indiretta, acqua doppiamente marcata, DXA/multicompartimentale, *Compendium of Physical Activities*) e **scelgo il modello più semplice con evidenza migliore** per un uomo atleta ibrido adulto.
2. Ogni scelta va in `SCIENTIFIC_METHODS.md` con **equazione, coefficienti, unità, DOI/PMID, popolazione, errore noto, limiti, alternative scartate e perché**, più lo **stato di verifica**: *letta sul testo primario* / *solo abstract* / *solo fonte secondaria*. **Una formula la cui sorgente non ho potuto leggere almeno nell'abstract non entra.**
3. **Test numerico indipendente** (due strade di calcolo), **versione** e data di attivazione; `Provenance` sulla grandezza; schermata "Come è calcolato".
4. **L'utente non approva più ogni formula**, ma: (a) ogni release dichiara *quali numeri dell'utente cambiano* con **prima/dopo**; (b) se l'evidenza è debole o contestata (es. BIA senza riferimento) **lo dico e non scelgo in silenzio**; (c) ogni modello ha un interruttore e può tornare indietro.
5. **Accesso alle fonti, verificato oggi:** da questa sessione raggiungo le **E-utilities di PubMed** (abstract e metadati) e il registro npm; i testi integrali degli editori spesso no (paywall/403), quindi la lettura sul testo primario resta l'eccezione e la dichiaro.

---

## «Riempi i buchi» verso i limiti del giorno (SNW-601, decisioni dell'AI dell'11/11/2026, l'utente può cambiarle)
Codice: `packages/domain/src/fillplan.ts` (sopra `autoPlan`), foglio «Riempi i buchi» del Piano con la scelta della fonte (`?sheet=fill&from=limits`). Sono **scelte di prodotto/ingegneria, non fisiologia**: nessun numero entra nel registro scientifico.
| Tema | Decisione |
|---|---|
| Dati sull'alimento | Due campi **facoltativi** su Food: `role` (P proteine, C carboidrati, V verdura, F grassi, R frutta, D latticini, S snack) e `portion` {min, max} nella base (g/ml) o in pezzi/confezioni dichiarati. Alimenti e backup vecchi si leggono invariati (nessuna migrazione: assenti = alimento non usato dal riempimento); esportazione a tabelle con 4 colonne nuove. |
| Ricette | Due campi **facoltativi** anche su Recipe (SNW-980): `role` (stessi codici) e `portion` {min, max} **in porzioni** (0 < min ≤ max ≤ 20, arrotondate a mezze porzioni; senza intervallo: **1–2 porzioni**, dichiarato nel foglio). Una ricetta copre **una** parte del pasto (il suo ruolo); si usa solo se ogni ingrediente è noto per i nutrienti con limite e se né lei né un suo ingrediente è escluso. Backup e ricette vecchi si leggono invariati; esportazione con colonne `role`, `portionMin`, `portionMax`; nell'editor stanno nella sezione chiusa «Tempo, procedimento e ruolo nel piano» (altezza invariata). Stesse garanzie e stessi test di proprietà degli alimenti. |
| Alimenti usati | Solo quelli **con un ruolo** e con **energia e ogni nutriente che ha un limite noti** (sconosciuto ≠ 0): gli altri sono esclusi e contati nel foglio. |
| Porzione non indicata | Intervallo prudente per ruolo, **dichiarato nel foglio con i nomi**: P 80–200 g, C 40–120, V 100–300, F 5–15, R 80–200, D 100–250, S 15–40. Arrotondamento a 5 g/ml, pezzi interi. |
| Quote per pasto | Proporzionali alle **kcal medie già pianificate** in quel pasto nelle 4 settimane prima (ridistribuite dentro la quota predefinita dei pasti osservati); altrimenti predefinite **colazione 25 %, spuntino 10 %, pranzo 35 %, merenda 10 %, cena 20 %** (etichette IT/EN; un pasto inventato vale 10 %). **Quote scelte dall'utente (SNW-981):** record `fill_preferences` (uno per utente, id fisso, sincronizzato ed esportato) con la quota in % per etichetta di pasto (1–100, al massimo 12 pasti; contano solo le proporzioni): sostituisce quella del piano e quella predefinita **solo per i pasti scritti**; foglio `?sheet=shares` raggiungibile dal foglio «Riempi» (accanto a ogni campo la quota di adesso); «Ripristina predefinite» cancella il record. |
| Composizione dei pasti | Colazione C + D/P + R; spuntino/merenda R/S/D; pranzo e cena P + C + V + F; altri pasti P + C + V. Una parte senza alimenti adatti resta vuota (detto nel foglio). |
| Obiettivo | Un intervallo → il centro; solo massimo di energia → il massimo stesso; solo massimo di un macro → solo tetto; solo minimo → almeno quello. |
| Garanzie | **Mai oltre un massimo** (senza tolleranza: dopo il calcolo le porzioni si tagliano, fino al minimo, poi la voce cade); porzioni sempre nel loro intervallo; giorno con valori mancanti nel piano esistente **non riempito**; deterministico (seme fisso); idempotente (riempire un piano già riempito non propone nulla). Verificate con test di proprietà (fast-check). |
| Perché non arrivo al limite (SNW-985) | Dopo il riempimento ogni giorno con un traguardo (il **minimo**, oppure il **massimo dell'energia** da solo) e un totale **più del 10 % sotto** (`FILL_SHORT_TOLERANCE`, scelta ingegneristica) riceve `short` e `why`: le voci aggiunte **già al massimo del loro intervallo**, i **massimi** che hanno tagliato porzioni, i pasti rimasti vuoti **senza alimenti del ruolo che serve**. Il foglio li scrive in parole semplici, **ognuno è un link al gesto** (scheda dell'alimento o della ricetta per allargare il massimo, limiti, elenco alimenti per dare un ruolo), raggruppa i giorni con le stesse cause e non ripete le cifre (già nella lista «Dopo»). Solo fatti visti dal riempimento: se non c'è nulla da indicare dice che gli altri pasti sono pieni o che non c'è altro spazio. Caso di prova: la giornata che si ferma a 1410 su 2200 kcal nomina pollo, riso e zucchine «già alla porzione massima». |
| Altra proposta (SNW-982) | Il seme di `autoPlan` è il numero della proposta (1 = la prima, quella di sempre) e sta nell'URL (`&seed=N`): «Altra proposta» passa al numero successivo, «Proposta precedente» torna indietro e riconsegna **esattamente** la stessa proposta (deterministica); ricaricare resta sulla stessa. Ogni proposta rispetta gli stessi limiti. |
| Dispensa (SNW-983) | Se ci sono movimenti di magazzino, il Piano li legge e li passa ad `autoPlan` (`pantry`): fra alimenti che vanno bene per la stessa parte è preferito ciò che c'è in casa (peso predefinito di `autoPlan`, mai obbligatorio); il foglio lo dichiara. Non cambia i limiti né le garanzie. |
| Interfaccia | Anteprima voce per voce con interruttori, kcal del giorno «dopo» rispetto al limite, note su ciò che è stato dedotto o escluso; si applica come **un solo passo annullabile**. Nella scheda alimento il ruolo sta sulla riga delle note e l'intervallo compare solo quando c'è un ruolo (altezza dell'editor invariata). |
