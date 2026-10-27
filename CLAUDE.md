# CLAUDE.md — regole permanenti di Sinew

Valgono per **ogni** sessione e ogni AI. Leggere prima di toccare qualsiasi file, poi `docs/AGENT_HANDOFF.md`.

## Cos'è
PWA per un atleta ibrido (corsa, calisthenics, forza) con nutrizione, pasti, dispensa, spesa, check-in, energia, composizione corporea e allenamenti. Un unico motore di dati; offline-first; sync multi-dispositivo. Nome: **Sinew**. Progetto nato dall'audit del vecchio Engine (`docs/LEGACY_AUDIT.md`); **le regole del vecchio Engine (tra cui "non eliminare mai funzionalità") non valgono qui**: vale l'inventario in `docs/LEGACY_AUDIT.md` e la mappa `docs/LEGACY_MAP.csv`.

## Lingua
L'utente scrive in italiano: rispondere e documentare in italiano. Codice, commit e identificatori in inglese. L'interfaccia è **italiano + inglese** (i18n dal primo giorno), unità metriche.

## Il vecchio Engine
`iantomasi-nicola/engine` **non si modifica e non si pubblica da qui**. Si legge solo per recuperare conoscenza. Nessun codice si copia senza decisione esplicita: si riscrive.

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
6. **CSS**: CSS Modules + custom properties + `@layer`. Vietati `!important`, colori/px fuori dai token, stili inline salvo variabili dinamiche. Un solo tema: **scuro**.
7. **Ogni bug**: prima un test che lo riproduce, poi il fix.
8. **Nessun codice morto, nessuna logica parallela, nessun wrapper che riscrive un altro componente.** Se si sostituisce qualcosa, si elimina il vecchio.
9. **Nessuna scorciatoia** (accrocchi, flag temporanei, `// TODO` senza issue). Se una cosa non si può fare bene ora, si registra nel backlog.

## Scienza (nutrizione, energia, composizione corporea, allenamento)
Le formule le sceglie l'AI dai **gold standard** (PubMed, meta-analisi/revisioni sistematiche, consensus, Compendium of Physical Activities, metodi di riferimento come calorimetria indiretta, acqua doppiamente marcata, DXA/multicompartimentale). Ogni scelta in `docs/SCIENTIFIC_METHODS.md` con equazione, coefficienti, unità, DOI/PMID, popolazione, errore, limiti, alternative scartate e **stato di verifica** (testo primario / solo abstract / solo secondaria). Una formula senza almeno l'abstract letto non entra. Test numerico indipendente (due strade di calcolo), versione e data di attivazione, interruttore. L'evidenza debole o contestata si dichiara, non si sceglie in silenzio. A ogni release si dichiara quali numeri dell'utente cambiano (prima/dopo). Non promettere precisioni non dimostrate.

## Design
Premium, minimale, tecnico/sobrio; Material 3 (ruoli colore generati da un seed non blu), tema scuro unico, niente blu nell'interfaccia. Token come fonte unica (`docs/DESIGN_SYSTEM.md`). Nessun bordino decorativo, nessun numero ripetuto nella stessa schermata, sezioni ripiegabili chiuse di default, nessun componente "appoggiato". Layout specifici per telefono, tablet e desktop; movimento da token, `prefers-reduced-motion` rispettato. **Principio "aprirla meno"**: cattura passiva, precompilazione, conferme a un tocco.

## Routing modello ed effort — regola obbligatoria
Prima di ogni nuovo task sostanziale scegli il modello ed effort più economici adeguati alla qualità richiesta, secondo [docs/MODEL_ROUTING.md](docs/MODEL_ROUTING.md). **Mai effort sopra High.** Se conviene cambiare modello o effort rispetto a quello attuale, **fermati prima di iniziare il task** e scrivi: **«Bro, imposta questo ora: [MODELLO] — effort [LIVELLO].»**, con breve motivazione e comandi disponibili; attendi la conferma dell'utente. Evita interruzioni per micro-task simili. Questo vale per tutte le AI, senza eccezioni.

## Git e collaborazione (1–2 AI in parallelo)
- Commit **piccoli e atomici**, **Conventional Commits** (`feat`, `fix`, `refactor`, `test`, `docs`, `chore`, `wip`), push frequenti.
- Branch `ai/<ruolo>/<task>`; `main` solo per integrazione dopo CI verde. **Niente force-push, reset distruttivi, riscrittura della storia.**
- Prima di iniziare: leggere `docs/AGENT_HANDOFF.md`, `git fetch`, vedere branch e commit recenti. Due AI non toccano gli stessi pacchetti.
- Limite di sessione in arrivo: salvare subito un commit `wip:` sul proprio branch e aggiornare `docs/AGENT_HANDOFF.md`.
- Ogni richiesta nuova dell'utente va **subito** nel backlog (`docs/LEGACY_MAP.csv` / issue) con una milestone, mai solo in chat.
- Non creare pull request se l'utente non lo chiede.

## Pubblicazione
Commit, push, merge e deploy sono operazioni diverse. **Staging: si pubblica in autonomia dopo CI e test verdi. Produzione: solo con la conferma esplicita dell'utente.** Una release per milestone. Dopo ogni pubblicazione, **Release Report in chat** (modello in `docs/RELEASE_NOTES.md`): versione, URL, SHA, branch, stato deploy; novità; dove trovarle; come provarle (checklist numerata con risultati attesi); dispositivi; test reali; rollback; roadmap. Dopo il deploy la release è «pubblicata / in attesa di collaudo», non «approvata».

## Definition of Done
Funzione che opera · test eseguiti davvero · UX verificata su telefono (390), tablet (820) e desktop (1440) · dati coerenti dopo reload e offline · documentazione e backlog aggiornati · nessuna regressione critica · budget di prestazioni rispettati · problemi residui dichiarati.

## Dispositivi dell'utente (per i collaudi)
Pixel 9a (Chrome; unico con Web Bluetooth per la bilancia S400), iPad Air 4 (Safari, PWA installata), PC Fedora (Chrome, Firefox, Brave).
