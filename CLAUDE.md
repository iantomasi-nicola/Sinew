# CLAUDE.md — regole permanenti di Sinew

Valgono per **ogni** sessione e ogni AI. **Per riprendere il lavoro (anche se ti dicono solo «leggi la repo e fai il lavoro»): `AGENTS.md` → `docs/START_HERE.md`.** Leggere prima di toccare qualsiasi file, poi `docs/AGENT_HANDOFF.md` e `docs/MODEL_ROUTING.md`.

## Cos'è
PWA per un atleta ibrido (corsa, calisthenics, forza) con nutrizione, pasti, dispensa, spesa, check-in, energia, composizione corporea e allenamenti. Un unico motore di dati; offline-first; sync multi-dispositivo. Nome: **Sinew**. Progetto nato dall'audit del vecchio Engine (`docs/LEGACY_AUDIT.md`); **le regole del vecchio Engine (tra cui "non eliminare mai funzionalità") non valgono qui**: vale l'inventario in `docs/LEGACY_AUDIT.md` e la mappa `docs/LEGACY_MAP.csv`.

## Lingua
L'utente scrive in italiano: rispondere e documentare in italiano. Codice, commit e identificatori in inglese. L'interfaccia è **italiano + inglese** (i18n dal primo giorno), unità metriche.

## Il vecchio Engine e Smart Legacy Reuse (regola permanente, utente 28/10/2026)
`iantomasi-nicola/engine` **non si modifica e non si pubblica da qui**: è in sola lettura e deve continuare a funzionare. Si **riusa il suo valore, ma solo ciò che merita di essere mantenuto**. Per ogni funzione, algoritmo, componente, integrazione o test legacy si sceglie una strategia, annotata in `docs/LEGACY_REUSE.md`:
- **REUSE**: codice corretto, verificato, indipendente, compatibile e sicuro → riuso con modifiche minime; non si riscrive codice valido per modernità.
- **ADAPT**: logica che funziona ma va portata a TypeScript strict, estratta dallo stato globale, separata in dominio/UI/persistenza, con Zod e contratti di Sinew → si adatta (se è davvero più rapido e sicuro).
- **REIMPLEMENT**: utile ma strutturalmente problematico → si recuperano comportamento, casi limite, algoritmi verificati, test di regressione e conoscenze sulle integrazioni, e si riscrive.
- **DISCARD**: morto, duplicato, incoerente, insicuro, legato alla navigazione simulata o contrario all'identità di Sinew → non si porta.
Prima di portare qualcosa si **verifica che il comportamento legacy sia corretto**: una regressione legacy non diventa specifica. I test di Engine (casi di dominio, test numerici indipendenti, scenari end-to-end) sono patrimonio da recuperare; dove una formula cambia per evidenza migliore non si forza l'uguaglianza con Engine: si documenta la differenza e si verifica il nuovo risultato. **Mai** ereditare: il grande HTML, lo stato globale `S`, HTML a stringhe/regex, gli override CSS con `!important`, i wrapper delle schermate, la sync fragile, due implementazioni della stessa logica. Successo = funzioni affidabili nel minor tempo e basso costo di manutenzione, non righe copiate. Le regole del vecchio Engine («non eliminare funzionalità» ecc.) non valgono qui.

## V0.5 Alpha (regola permanente, utente 28/10/2026)
Sequenza **V0 → V0.5 Alpha → V1 Beta → V1 Stable**. La V0.5 è la prima versione usabile ogni giorno: Foods, Recipes, Meal Plan, Check-in, Energy, Progress, **Shopping List + Pantry (priorità massima)**, **Open Food Facts** e **intervals.icu in sola lettura** sono Must Have (perimetro in `docs/ROADMAP.md`). Non è una seconda beta e non si usano sync o soluzioni provvisorie: senza sync pronta si lavora in modalità locale dichiarata, con backup/export verificati.

## Dati personali e segreti (la repo può essere pubblica)
- **Mai** in git, in chat, in log o nei test: backup reali dell'utente, chiavi API (AI, intervals.icu), bind key della bilancia, `service_role` di Supabase, token, password. Le fixture sono **sintetiche o anonimizzate**.
- Segreti solo in GitHub Secrets / Supabase / Cloudflare. Chiavi utente solo sul dispositivo.
- Il progetto Supabase del vecchio Engine non si usa mai nei test.

## Regole di ingegneria
1. **TypeScript strict**, nessun `any` non giustificato. Ogni dato che entra (rete, backup, AI, BLE) passa da uno schema Zod; se invalido va in quarantena con messaggio, mai pagina bianca.
2. **Dominio puro** in `packages/domain` (nessun import di UI, rete o storage). Il confine tra pacchetti è imposto dal lint.
3. **Tre cose diverse**: scorta reale (movimenti di magazzino), consumo pianificato (piano), consumo effettivo (log). Le proiezioni sono funzioni pure e non scrivono mai.
4. **Tipi che prevengono i bug**: `Quantity` con unità, `Money` in centesimi con valuta e provenienza, `null ≠ 0`, `Provenance` (misurato / derivato / stimato) su ogni grandezza fisiologica.
5. **Ogni schermata e ogni foglio è una rotta (URL).** Nessuna cronologia simulata.
6. **CSS**: CSS Modules + custom properties + `@layer`. Vietati `!important`, colori/px fuori dai token, stili inline salvo variabili dinamiche. Solo tema **scuro**, con **più palette selezionabili** dall'utente (nessun blu in nessuna).
7. **Ogni bug**: prima un test che lo riproduce, poi il fix.
8. **Nessun codice morto, nessuna logica parallela, nessun wrapper che riscrive un altro componente.** Se si sostituisce qualcosa, si elimina il vecchio.
9. **Nessuna scorciatoia** (accrocchi, flag temporanei, `// TODO` senza issue). Se una cosa non si può fare bene ora, si registra nel backlog.

## Scienza (nutrizione, energia, composizione corporea, allenamento)
Le formule le sceglie l'AI dai **gold standard** (PubMed, meta-analisi/revisioni sistematiche, consensus, Compendium of Physical Activities, metodi di riferimento come calorimetria indiretta, acqua doppiamente marcata, DXA/multicompartimentale). Ogni scelta in `docs/SCIENTIFIC_METHODS.md` con equazione, coefficienti, unità, DOI/PMID, popolazione, errore, limiti, alternative scartate e **stato di verifica** (testo primario / solo abstract / solo secondaria). Una formula senza almeno l'abstract letto non entra. Test numerico indipendente (due strade di calcolo), versione e data di attivazione, interruttore. L'evidenza debole o contestata si dichiara, non si sceglie in silenzio. A ogni release si dichiara quali numeri dell'utente cambiano (prima/dopo). Non promettere precisioni non dimostrate.

## Design
Premium, minimale, tecnico/sobrio; Material 3 (ruoli colore generati da un seed non blu), tema scuro unico, niente blu nell'interfaccia. Token come fonte unica (`docs/DESIGN_SYSTEM.md`). Nessun bordino decorativo, nessun numero ripetuto nella stessa schermata, sezioni ripiegabili chiuse di default, nessun componente "appoggiato". Layout specifici per telefono, tablet e desktop; movimento da token, `prefers-reduced-motion` rispettato. **Principio "aprirla meno"**: cattura passiva, precompilazione, conferme a un tocco.

## Selezione del modello AI (regola permanente, dettagli in `docs/MODEL_ROUTING.md`)
Prima di ogni nuovo task significativo valuta quale modello Claude e quale effort danno il miglior equilibrio tra qualità, affidabilità, velocità e quote: **il modello meno costoso capace di fare correttamente il lavoro**. Haiku Low (documentazione semplice, riassunti, ripetitivo) · Sonnet Low/Medium (sviluppo ordinario, UI, bug, test) · Sonnet High (integrazioni e modifiche complesse) · Opus Medium/High (architettura, ricerca scientifica difficile, algoritmi critici, problemi sistemici). **Mai effort oltre High** (vietati Max, Extra High o equivalenti). **Ordine di applicazione:** (1) il modello predefinito è **Sonnet Medium** e l'orchestratore **delega ai sub-agenti il modello più adatto** (Opus per architettura, algoritmi critici e scienza; Haiku per il banale), quindi l'utente non cambia modello a mano; (2) **solo se un compito difficile richiede un dialogo continuo con l'utente e non si può delegare**, fermati prima di iniziare e scrivi: «Bro, imposta questo ora: [MODELLO] — effort [LIVELLO]», con breve spiegazione e come cambiare, e **attendi «fatto»**. Non interrompere per le piccole operazioni. Regole complete in `docs/MODEL_ROUTING.md`. Vale per tutte le AI e gli agenti, sub-agenti inclusi.

## Avanzamento dei sub-agenti (regola permanente, utente 28/10/2026)
**Ogni sub-agente comunica la propria percentuale di completamento ogni 5%** (5, 10, 15 … 100): un messaggio breve «NN% — cosa è fatto, cosa segue» al coordinatore che lo ha lanciato (SendMessage) e, in più, il campo `progress: NN%` aggiornato nella propria prenotazione in `docs/claims/` a ogni passo del 5% (se il commit è locale resta nel suo ramo). La percentuale è una stima onesta del lavoro previsto nel prompt (non 100% finché lint, typecheck e test non sono verdi); se una stima sale o scende per un imprevisto lo dichiara. Chi lancia un sub-agente **mette questa regola nel suo prompt** e riferisce all'utente l'avanzamento ricevuto. Vale per tutte le AI e per i sub-agenti dei sub-agenti.

## Domande all'utente (regola permanente, utente 28/10/2026)
Se hai dubbi, **chiedi in un blocco di codice da compilare** (una riga per domanda, con la tua raccomandazione e il valore predefinito che userai se non risponde) e **chiedi solo ciò che serve davvero all'utente**: decisioni di prodotto, segreti/credenziali, produzione, azioni su servizi reali. Tutto il resto lo decidi tu e lo annoti. Non fermarti ad aspettare: procedi sul resto del lavoro.

## Screenshot all'utente (regola permanente, utente 28/10/2026)
Quando l'interfaccia cambia in modo sostanziale (nuova schermata, nuovo flusso, cambio di layout o di stile), **invia all'utente gli screenshot** (telefono 390 e, se utile, tablet/desktop) con una riga di spiegazione, senza aspettare che li chieda. Vale a ogni integrazione di una schermata e a ogni release; gli screenshot si guardano prima di inviarli.

## Revisione critica degli screenshot (regola permanente, utente 12/11/2026)
Ogni screenshot che si produce si **guarda con l'occhio di un designer di prodotto espertissimo**, non per «vedere se si apre»: va giudicato apertamente se la UX è scadente. Si cercano: disallineamenti (bordi sinistri/destri, titoli, colonne), gap e spazi vuoti inutili o fuori scala, elementi sovrapposti o fuori posto (barre, bottoni, sheet), gerarchia confusa, numeri o stati ripetuti, testi troncati o con vedove, target sotto 44 px, icone senza nome, azioni primarie multiple, incoerenze con le schermate sorelle, contrasto debole, difetti per palette e per larghezza (390/820/1440), bug visibili (stati rotti, caricamenti, scroll). Ogni difetto trovato si **corregge subito** (con un test di misura che lo prevenga) o, se non si può, si registra nel backlog con l'evidenza: **mai inviare all'utente uno screenshot con difetti noti senza dirlo**. Le misure automatiche non sostituiscono lo sguardo: servono a non regredire. Vale per l'orchestratore e per tutti i sub-agenti, che devono riportare nel report i difetti visti e come li hanno risolti.

## Percentuale di completamento per versione (regola permanente, utente 28/10/2026)
Si tiene aggiornata in `docs/ROADMAP.md` («Avanzamento per versione») la **percentuale di completamento di ogni versione** (V0 Foundation, V0.5 Alpha, V1 Beta, V1 Stable) e il **totale pesato**, con le stime motivate e la data. **Ogni volta che una versione o il totale attraversa un multiplo del 10%** (10, 20, 30 …) la principale lo comunica all'utente in chat in una riga («V0.5: 60% · Beta: 30% · Stable: 10% · Totale: 40%»), oltre agli aggiornamenti dei sub-agenti. Le percentuali sono stime oneste del lavoro previsto (mai gonfiate), contano una funzione «fatta» solo con test eseguiti e UI verificata; il collaudo dell'utente è un passaggio a parte (`docs/ACCEPTANCE.md`).

## Comunicazione con l'utente (regola permanente)
L'utente deve capire **esattamente** cosa succede. Durante il lavoro, **aggiornamento passo passo in chat**, in italiano semplice:
- **Prima** di ogni blocco di lavoro: cosa sto per fare e perché, in una o due frasi.
- **Durante**: un aggiornamento breve a ogni passo concluso (cosa è stato fatto, cosa ha dato come risultato, cosa viene dopo). Mai lunghi silenzi.
- **Problemi e decisioni**: quando qualcosa fallisce, cambia piano o si sceglie tra alternative, dirlo subito con la ragione, senza minimizzare.
- **Termini tecnici**: spiegarli la prima volta in una riga; niente sigle non definite.
- **Alla fine**: riepilogo di cosa è fatto, cosa no, cosa deve fare l'utente (se qualcosa).
Gli aggiornamenti non sostituiscono il Release Report né la documentazione in repo.

## Beta prima, poi V1.0 (regola permanente, utente 27/10/2026)
Si sviluppa **subito una beta online il prima possibile, già funzionante e con TUTTO ciò che è previsto da V1**; poi raffinazioni fino alla V1.0 definitiva. Si costruisce **in ampiezza per fette verticali** (B1–B5 in `docs/ROADMAP.md`): ogni funzione in forma minima ma intera, poi si approfondisce. Non negoziabili anche in beta: dati al sicuro (sync, backup, migrazione), segreti, formule solo dal registro con provenienza. Criteri in `docs/PRODUCT_SPEC.md` §2bis. Nuove richieste non allargano la beta senza indicazione esplicita dell'utente. La beta in produzione solo con la sua conferma.

## Git e collaborazione (1–2 AI in parallelo)
- Commit **piccoli e atomici**, **Conventional Commits** (`feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `wip`), push frequenti.
- Branch `ai/<ruolo>/<task>`; `main` solo per integrazione dopo CI verde. **Niente force-push, reset distruttivi, riscrittura della storia.**
- Prima di iniziare: leggere `docs/AGENT_HANDOFF.md`, `git fetch`, vedere branch e commit recenti. Due AI non toccano gli stessi pacchetti: **ogni compito si prenota in `docs/claims/`** (un file per compito, `scripts/claims.sh --fetch` mostra tutte le prenotazioni su tutti i rami) e si pusha la prenotazione **prima** di lavorare.
- Limite di sessione in arrivo: salvare subito un commit `wip:` sul proprio branch e aggiornare `docs/AGENT_HANDOFF.md`.
- Ogni richiesta nuova dell'utente va **subito** nel backlog (`docs/LEGACY_MAP.csv` / issue) con una milestone, mai solo in chat.
- Non creare pull request se l'utente non lo chiede.

## Pubblicazione
Commit, push, merge e deploy sono operazioni diverse. **Staging: si pubblica in autonomia dopo CI e test verdi. Produzione: solo con la conferma esplicita dell'utente.** Una release per milestone. Dopo ogni pubblicazione, **Release Report in chat** (modello in `docs/RELEASE_NOTES.md`): versione, URL, SHA, branch, stato deploy; novità; dove trovarle; come provarle (checklist numerata con risultati attesi); dispositivi; test reali; rollback; roadmap. Dopo il deploy la release è «pubblicata / in attesa di collaudo», non «approvata».

## Definition of Done
Funzione che opera · test eseguiti davvero · UX verificata su telefono (390), tablet (820) e desktop (1440) · dati coerenti dopo reload e offline · documentazione e backlog aggiornati · nessuna regressione critica · budget di prestazioni rispettati · problemi residui dichiarati.

## Dispositivi dell'utente (per i collaudi)
Pixel 9a (Chrome; unico con Web Bluetooth per la bilancia S400), iPad Air 4 (Safari, PWA installata), PC Fedora (Chrome, Firefox, Brave).
