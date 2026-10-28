# V05_BRIEF — cosa ha chiesto l'utente il 28/10/2026 (per l'AI principale)

Sintesi fedele dei due prompt dell'utente («Accelerated Development, Smart Legacy Reuse & V0.5 Alpha» e la sua integrazione). Dove un punto è già in un documento, rimanda lì. **Chi legge: eseguire, non ripianificare** (l'utente: «non ricominciare la pianificazione da zero»).

## Missione
Ottenere nel minor tempo ragionevole una prima versione di Sinew **usabile ogni giorno**, riusando il valore di Engine senza copiarne l'architettura. Ordine di priorità: velocità · massimo riuso · qualità/affidabilità · architettura sostenibile · identità di Sinew · meno debugging/regressioni/token · poter usare l'app prima della Beta. «Soluzione che produce prima una funzione completa, testata, manutenibile e utile.» Né riscrittura perfezionista né migrazione indiscriminata.

## Regole nuove (già in `CLAUDE.md`)
- **Smart Legacy Reuse** (REUSE/ADAPT/REIMPLEMENT/DISCARD) + inventario `docs/LEGACY_REUSE.md` ordinato per valore/costo; si approfondisce un modulo quando serve implementarlo, non settimane di sola documentazione. Priorità iniziale dell'inventario: nutrizione e macro → Food/Recipes/porzioni → Meal Plan → quantità/confezioni/prezzi → Pantry/Shopping → check-in/peso/energia → running/VDOT/zone/massimali → Open Food Facts e intervals.icu → parser workout → import/export.
- Prima di portare una funzione si **verifica che Engine sia corretto**; test di Engine = patrimonio (casi di dominio, test numerici indipendenti, scenari e2e).
- **Test differenziali** Engine→Sinew sugli stessi dati sintetici (ricetta→nutrienti, piano→totali, stesso fabbisogno, stessa attività, peso+profilo→energia). Se una formula cambia per evidenza migliore: non forzare l'uguaglianza, documentare la differenza e verificare il nuovo valore in modo indipendente. Per ogni modulo migrato: verificare legacy → bug/assunzioni → trasferire test → adattare/reimplementare → test unitari e integrazione → e2e → persistenza/reload/offline → registrare ciò che è stato davvero verificato (mai dichiarare un test passato se non eseguito).
- **Mai**: il grande HTML, stato globale `S`, HTML a stringhe/regex, override CSS con `!important`, wrapper delle schermate, sync fragile/merge improvvisati, due implementazioni della stessa logica. Anche **niente overengineering** (nessuna astrazione senza uso nella milestone).

## V0.5 Alpha (in `docs/ROADMAP.md` e `docs/PRODUCT_SPEC.md` §2ter)
Sequenza V0 → **V0.5 Alpha** → V1 Beta → V1 Stable. Non una seconda Beta. **Must Have:** Foods; Recipes; Meal Plan (giorno, quantità, kcal/macro, consumato effettivo, settimana semplice se non rallenta); Check-in (peso e dati essenziali, storico, correzione); Energy (BMR/TDEE/target solo con algoritmi validati, misurato/derivato/stimato, niente doppio conteggio NEAT/EAT); Progress (trend peso, riepilogo nutrizionale, giorno/settimana, grafici corretti); e, dall'integrazione:
1. **Shopping List + Pantry — PRIORITÀ MASSIMA:** lista generata da Meal Plan e Recipes; sottrae la dispensa; confezioni/unità/prezzi/quantità; aggiunta rapida di alimenti ed extra non alimentari; spunta acquisti che aggiorna la dispensa **con annullamento**; aggiornamento automatico al cambio di ricette/pasti/scorte; offline e persistenza; **un solo motore di dominio** per Foods/Recipes/Meal Plan/Pantry/Shopping.
2. **Open Food Facts — alta:** ricerca per nome e barcode, **scanner da smartphone**, import nutrienti, duplicati, dati mancanti, cache locale, errori API; riuso di parser/integrazioni/test di Engine.
3. **intervals.icu — alta:** collegamento con credenziali gestite in sicurezza; import di attività, allenamenti pianificati e wellness (peso, passi); integrazione con Check-in/Energy/Progress; **prevenzione doppio conteggio energetico**; cache, aggiornamento automatico, offline; **solo lettura** all'inizio, scritture solo dopo verifiche e conferma esplicita; massimo riuso di Engine.
Dati: persistenza locale, offline sulle funzioni presenti, export/restore verificati, importazione progressiva e sicura da Engine. **Rinviare:** Workout Live completo, S400, AI complessa, report premium, ottimizzatori, rifiniture grafiche, automazioni secondarie. Non sacrificare Check-in, Energy, Meal Plan, Foods.
**E2E obbligatorio** (SNW-284): Open Food Facts → Foods → Recipes → Meal Plan → Pantry → Shopping → acquisto → consumo → Check-in + intervals.icu → Progress, con quantità, nutrienti, persistenza, offline.

## Migrazione dati (importatore R12)
Non distruttiva, **ripetibile e idempotente, reversibile**, validazione profonda, rapporto importati/scartati/da correggere, riconciliazione dei dati principali, **backup prima dell'importazione**; nessun dato reale nei test, nessun segreto nel repo; nessuna sync bidirezionale provvisoria con Engine. Per la V0.5 basta un importatore affidabile dei dati fondamentali.

## Sync e affidabilità
Offline e dati locali prima di tutto. Se la sync non è pronta: **modalità locale dichiarata** con backup/export verificati e avviso. Nessuna sync insicura/temporanea. Prima del multi-dispositivo verificare: primo accesso, merge/conflitti, perdita/ritorno rete, scritture concorrenti, ripetizione richieste, dati malformati, restore, nessuna perdita locale, idempotenza/convergenza. **L'integrità dei dati prevale sulla velocità.**

## Identità e design
**Il planner di Engine (utente, 28/10): «mi va quasi bene tutto così com'è».** Per il planner pasti si intende **soprattutto la vista settimanale a 7 giorni da PC** (è quella da preservare con più cura; telefono e tablet restano adattamenti); vale anche per il planner allenamenti. Non ridisegnarlo: stesse funzioni, stesse interazioni e stessa disposizione (SNW-286; righe legacy L184–L210 in `docs/LEGACY_MAP.csv`), riscritte sopra il dominio pulito e con i token di Sinew; ogni cambio di comportamento va chiesto all'utente.
Dark, token del progetto, componenti coerenti, responsive telefono/tablet/desktop, poche azioni per le operazioni quotidiane. Recuperare da Engine le intuizioni d'uso, non la UI. Per la V0.5: chiarezza, velocità, correttezza prima di microanimazioni; il redesign non è una scusa per ritardare l'Alpha.

## Esecuzione e costi AI
Piccoli vertical slice completi (dominio → persistenza → UI); fasi A foundation, B riuso, C V0.5, D Beta, E Stable (allineate alla roadmap, senza milestone doppie). Modello meno costoso adeguato; i più potenti per architettura, sync, audit complessi, debug difficile; **mai oltre High**; test mirati durante il lavoro e suite completa ai gate; non più agenti di quanti se ne coordinano e mai due sullo stesso modulo; commit piccoli e frequenti; prima del limite salvare e documentare. Se un task richiede altro modello/effort: avvisare con la configurazione consigliata. **Il lavoro va avanti a oltranza** (l'utente: «vai coi task a oltranza», «durante la notte fino alle 7»).

## Pubblicazione
Branch dedicati, commit atomici, CI, staging dopo verifiche, **produzione solo con conferma esplicita**, rollback documentato. **Release Report sintetico dopo ogni pubblicazione** (versione/commit/URL; funzioni nuove o migrate; cosa funziona davvero; dove trovarle; checklist manuale con esiti attesi; test eseguiti; limiti/bug noti; prossima milestone). Una release non è «stabile» perché i test passano.

## Criteri di completamento V0.5
Flussi prioritari end-to-end · dati vivi a reload · offline verificato · export/restore · formule testate numericamente · nessun bug critico noto nei flussi inclusi · usabile su telefono e desktop · migrazione minima verificata su dati sintetici · funzioni mancanti riconoscibili · piano di test reale di **≥ 7 giorni**. Approvata solo dopo il collaudo dell'utente.

## Report iniziale richiesto dall'utente (da dare in chat)
Parti di Engine più convenienti da recuperare · parti da riscrivere · cosa entra in V0.5 · cosa resta in Beta · percorso più breve verso la prima Alpha · rischi principali · primo risultato implementato e verificato. (Inventario in `docs/LEGACY_REUSE.md`.)

## Divisione del lavoro in corso (28/10)
- **Secondaria (`…01EdSFFM`)**: parti pure e testabili in `packages/domain`/`packages/data` — `offmap`+`off-records` (OFF), `intervalsicu`+`icu-records`, `legacy-import` (R12), inventario `LEGACY_REUSE`; abitudini (`habits`) già fatte. Prenotazioni in `docs/claims/`.
- **Principale (`sinew-b5`)**: schermate (Foods→Recipes→Plan→Pantry/Shopping→Check-in/Progress), scanner barcode, Energy da `packages/science`, collegamento di rete e credenziali di OFF/intervals.icu, e2e SNW-284, differenziali SNW-285, rilascio staging e Release Report.
