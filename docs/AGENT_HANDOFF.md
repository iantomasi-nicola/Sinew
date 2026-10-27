# AGENT_HANDOFF — stato corrente e passaggio di consegne

Aggiornare questo file a **ogni** commit significativo e prima di un limite di sessione. Un'altra AI deve poter riprendere senza ricostruire il contesto.

## Stato (27/10/2026)
- **Fase:** pre-V0. Audit e proposta completati e approvati a livello di direzione dall'utente ("fai tutto tu" sulle decisioni di progetto). Nessun codice.
- **Repo:** `iantomasi-nicola/engine2` (provvisoria, da rinominare `sinew`; oggi **pubblica**, l'utente la renderà privata). Contiene solo documentazione.
- **Branch:** `main` (primo push di sola documentazione). Lavoro in corso su `claude/sinew-engine2-setup-0xhk4t` (branch assegnato dalla sessione cloud, in deroga alla convenzione `ai/<ruolo>/<task>`): policy modello, R-SCI, R1.
- **Repo effettiva:** il remoto clonato in questa sessione è `iantomasi-nicola/Sinew`.
- **AI attive:** 1 (questa sessione). Previsto al massimo 1 altra in parallelo.
- **Vecchio Engine:** `iantomasi-nicola/engine`, **non toccare**.

## Prerequisiti dell'utente (bloccano R0) — vedi `docs/SETUP.md`
| Cosa | Stato |
|---|---|
| Repo GitHub | Fatta (`engine2`) |
| GitHub App di Claude sulla repo | Collegata (la sessione ha accesso in scrittura) |
| Progetto Supabase `dev` e `prod` (UE) | **Fatto** (27/10): dev `ydxbeqnlxmpihryknpov`, prod `vxwgupopetfuypitkxji`, regione `eu-west-1`. Le chiavi *publishable* (pubbliche per progetto) le ha date l'utente in chat: entrano nella config dell'app in R0 |
| Account Cloudflare | **Fatto**; il progetto Pages lo crea la CI con Wrangler (`docs/SETUP.md` passo 3) |
| Token Cloudflare + secret GitHub (`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD_DEV/PROD`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) | **Guida data in chat il 27/10**, in attesa di «secret fatti» |
| Account intervals.icu di prova (sintetico) | **Fatto** |
| Repo privata | **Fatto** (utente, 27/10) |
| Backup del vecchio Engine | Fatto, fuori da ogni repo. Caricato in chat il 27/10: letto solo dallo spazio di upload della sessione; goal ricavati e riferiti in chat (SNW-241). **Contiene chiavi** (intervals.icu, mappe, servizi AI): consigliata la rotazione |

## Stato R0 (27/10/2026)
- **Fatto:** monorepo pnpm (`apps/web`, `packages/domain`, `tools/boundaries`, `spikes/r1-sync`), TypeScript 5.9.3 strict, lint dei confini con test, PWA installabile offline (it/en, tema scuro), budget di peso, CI verde, deploy di staging su Cloudflare Pages.
- **Staging:** https://staging.sinew-bsh.pages.dev (progetto Pages `sinew-bsh`: `sinew` era già preso). Deploy automatico a ogni push sui rami `ai/**` e `claude/**` che toccano app/pacchetti (`.github/workflows/deploy-staging.yml`). **Produzione: non esiste ancora e si crea solo su conferma esplicita dell'utente.**
- **Regole della repo:** sono ammesse solo azioni di `iantomasi-nicola` e di GitHub (checkout, setup-node); niente azioni di terzi (si usa corepack per pnpm). Il lancio manuale dei workflow funziona solo per file presenti su `main`.
- **Da fare:** protezione di `main` (ruleset), merge su `main` dopo il collaudo, Lighthouse PWA in CI, aggiornamento delle azioni Node 20 → 24 (avviso di GitHub), verifica a mano di installazione su Pixel e iPad.

## Lavoro parallelo (27/10/2026)
- **Integrato:** `packages/science` (53 test, formule SCI-EN/BC/TR con doppio calcolo), implementato da un sub-agente Sonnet; coefficienti ricontrollati a mano sul registro. Purezza imposta dal lint. Soglie di input da validare: SNW-249.
- **In corso (sub-agenti in worktree, senza push):** `packages/domain` (R2, Opus) e `supabase/` (R4 server, Opus). Da integrare con `git cherry-pick`, rigenerando il lockfile, dopo aver riletto il diff e rilanciato i controlli.

## Prossime azioni (in ordine)
1. **R-SCI** — prima passata **fatta** (27/10, branch `claude/sinew-engine2-setup-0xhk4t`): 14 voci nel registro di `docs/SCIENTIFIC_METHODS.md`, nessuna attiva; voci in sospeso in SNW-237.
2. **R1 Spike sync** — **fatto** (27/10): simulatore deterministico + property test in `spikes/r1-sync` (`pnpm check`; prova lunga `SIM_RUNS=50000 pnpm test`), ADR 0002 accettata (layer sottile, lock per utente). Il simulatore ha trovato e fatto correggere 2 bug del protocollo sugli orologi.
3. **R0 Foundation** appena disponibili Supabase/Cloudflare/secret: monorepo pnpm, CI, lint dei confini, PWA vuota che si installa, deploy di anteprima.
4. Aggiornare `docs/LEGACY_MAP.csv` con le nuove richieste dell'utente man mano.

## Decisioni ancora aperte
- Nome definitivo della repo (`sinew`) e verifica formale del nome.
- Spike R1: scelta del motore di sync (ADR 0002).
- Dettagli degli eventi: distanze di Sottozero (fine novembre 2026) e Stramilano (marzo 2027).
- Obiettivi (goal) concreti dell'utente: l'utente ha offerto il backup del vecchio Engine per ricavarli; il backup contiene dati personali e **non va mai committato**.

## Workflow multi-AI

- **Con 1–2 AI in parallelo (I1) il carico di coordinamento si riduce**: restano i ruoli come *cappelli* di una sessione (Architecture, Nutrition, Workout, Scientific Research, Frontend, Design Review, QA, Release), non agenti separati. Due sessioni lavorano su pacchetti diversi (es. una su `domain`+`data`, l'altra su `ui`+`apps/web`) per non toccare gli stessi file.
- **Release (I2/I3/I4):** una release a ogni milestone; **staging: pubblico io in autonomia dopo CI e test verdi**; **produzione solo con la conferma dell'utente**; il Release Report lo leggi **in chat**.
- **Una sola fonte di coordinamento: GitHub Issues + Projects** (non file `claim.sh` su un ramo). Un'issue per task con label `owner:<agente>`, `milestone`, `blocked-by`; una **PR in bozza** è la prenotazione. `docs/AGENT_HANDOFF.md` ne riassume lo stato.
- **Branch/worktree**: `ai/<agente>/<task>`; commit piccoli e frequenti con **Conventional Commits** (`feat|fix|refactor|test|docs|wip`) verificati da commitlint; push a ogni commit. `wip:` solo su branch dedicati, mai su `main`.
- **`main` protetto**: PR obbligatoria, CI verde, nessun force-push, niente reset distruttivi; merge solo dopo review + test.
- **Contratti stabili**: l'API pubblica di `packages/domain` e gli schemi Zod sono il contratto; un cambio passa da ADR + PR con label `contract`.
- **Skill/agenti**: Superpowers, frontend-design, Playwright e design review esistono come strumenti; prima di fidarmene verifico compatibilità e affidabilità sul repo (richiesta del prompt iniziale, §8), non li assumo.
- **Release Report** (obbligatorio): versione, URL, SHA, branch, stato deploy; novità; **dove trovarle**; **come provarle** (checklist numerata con risultati attesi); dispositivi; test reali; rollback; roadmap. Dopo il deploy la release è "pubblicata / in attesa di collaudo", non "approvata".

## Passaggio di consegne a un'altra AI (fine sessione del 27/10/2026)

**Leggere in quest'ordine:** `CLAUDE.md` → questo file → `docs/MODEL_ROUTING.md` (regola sul modello da usare, **da applicare prima di ogni task significativo**) → `docs/PRODUCT_SPEC.md` (decisioni dell'utente) → `docs/ROADMAP.md` → `docs/ARCHITECTURE.md` + `docs/adr/` → `docs/SCIENTIFIC_METHODS.md` → `docs/LEGACY_AUDIT.md` e `docs/LEGACY_MAP.csv`.

**Accesso:** la sessione deve avere in scope `iantomasi-nicola/engine2` (scrittura). Il vecchio Engine `iantomasi-nicola/engine` serve **solo in lettura** per recuperare conoscenza (cartella `docs/`: `PRODUCT_REQUIREMENTS.md`, `NUTRITION_*.md`, `BIA_PROPOSAL.md`, `BODY_COMPOSITION.md`, `review/AUDIT_2026-10-26.md`, `SECURITY_AUDIT.md`); non va modificato né pubblicato.

**Cosa è stato fatto in questa sessione:** audit del vecchio Engine, inventario Keep/Simplify/Later/Remove, proposta di architettura e roadmap, tre concept di identità (scelto **Sinew**), documentazione della repo, mappa dei requisiti (`LEGACY_MAP.csv`: 336 righe + 14 nuove). **Nessun codice, nessuna release.** Verificato: da una sessione AI si raggiungono le E-utilities di PubMed e il registro npm; i testi integrali degli editori spesso no.

**Cosa NON è stato fatto / è bloccato:**
- R0 è **bloccata** finché l'utente non crea i progetti Supabase dev/prod (UE), l'account Cloudflare + progetto Pages provvisorio e i secret GitHub (`docs/SETUP.md`).
- La repo è **pubblica**: l'utente la renderà privata. Non committare mai backup, chiavi o dati reali (`.gitignore` li blocca).
- Account intervals.icu di prova: da creare dall'utente (serve la sua email); poi generare file GPX/TCX/FIT sintetici.
- Obiettivi (goal) reali dell'utente: offerto il backup del vecchio Engine per ricavarli; se arriva, leggerlo solo nello scratchpad e ricavarne goal e una **fixture anonimizzata**, mai committare l'originale.
- Sottozero (29/11/2026) e Stramilano (21/03/2027): **10 km**; l'utente vuole il tempo previsto da Sinew (SNW-238, R14).

**Cosa fare per primo (senza prerequisiti dell'utente):**
1. **R-SCI**: revisione scientifica secondo l'agenda in `docs/SCIENTIFIC_METHODS.md` (PubMed via E-utilities). Compilare il registro con equazione, coefficienti, unità, PMID/DOI, popolazione, errore, limiti, alternative scartate e stato P/A/S. Una formula senza almeno l'abstract letto non entra. Partire da BMR/RMR, TEF, NEAT, EAT/MET (Compendium più recente), TDEE e calibrazione (famiglia Hall), BIA per atleti (candidato noto: Matias 2021, PMID 32770535, **da rileggere**).
2. **R1**: spike sul motore di sync (ADR 0002): simulatore deterministico con perdite, duplicati, riordini e orologi sballati + property test, **prima** del codice del motore; confronto con RxDB, PowerSync, ElectricSQL; si può fare in locale senza Supabase.
3. Quando l'utente completa il setup: **R0** (monorepo pnpm, CI, lint dei confini, PWA che si installa, deploy di anteprima su Cloudflare, budget di prestazioni).

**Richieste aperte verso l'utente (da riproporre se ancora senza risposta):** repo privata; riferimenti Supabase dev/prod (ref, URL, chiave publishable, regione); Cloudflare; secret GitHub (solo i nomi); account intervals.icu di prova; backup per i goal; distanze degli eventi.

**Regole di processo da ricordare:** commit atomici con Conventional Commits e push frequenti; branch `ai/<ruolo>/<task>` per il lavoro, `main` solo dopo CI verde (finché non c'è CI, solo documentazione); staging in autonomia, produzione solo con conferma dell'utente; Release Report in chat a ogni milestone; nessun force-push; 1–2 AI in parallelo senza toccare gli stessi pacchetti.

**Nota tecnica:** la palette Material 3 del concept si rigenera con `docs/brand/palette-gen.mjs` (seed rame `#B8641F`); la mappa `LEGACY_MAP.csv` è stata generata da `docs/PRODUCT_REQUIREMENTS.md` del vecchio Engine con regole scritte a mano (esito per ID): per aggiungere requisiti si modifica direttamente il CSV.
