# AGENT_HANDOFF — stato corrente e passaggio di consegne

Aggiornare questo file a **ogni** commit significativo e prima di un limite di sessione. Un'altra AI deve poter riprendere senza ricostruire il contesto.

## Aggiornamento operativo — sviluppo Codex, 27/10/2026

Questa sezione sostituisce lo stato delle sezioni storiche sotto.

- Repo attuale: `iantomasi-nicola/Sinew`; branch di lavoro `ai/codex/r1-sync-cursor-review`.
- **R1 in corso:** modello locale della visibilità delle sequenze e controesempio
  del cursore a finestra fissa; trasporto deterministico con perdite, duplicati,
  riordini e replay. TypeScript strict, 8 test cursore e 12 test trasporto verdi,
  inclusi 1.000 casi generati con seed fissi. Non è una verifica Postgres né un motore di sync.
- **R0 parziale:** workspace pnpm, pacchetto dominio senza dipendenze runtime,
  lint dei confini, lockfile e definizione GitHub Actions presenti;
  applicazione ancora da implementare. La CI remota
  va verificata dopo il push. Account cloud necessari solo alle relative integrazioni.
- Seguito richiesto: continuare per incrementi verificati, tenere aggiornata la repo.
  Il limite giornaliero dell'utente non è visibile all'agente.
- Riservati a Sonnet come proposta di ripartizione: direzione visiva, rifinitura UI
  e testi UX. Nessun vantaggio comparativo è stato misurato e nessun agente Sonnet
  è stato avviato. Codex prosegue con sync, dominio, infrastruttura e test.
- Completati `SNW-236` (cursore), `SNW-237` (trasporto) e `SNW-238` (allineamento
  documenti/ambiente). I primi due commit sono `b76630d` e `7aad405`, inviati al branch remoto.
- Completato `SNW-241`: fondamenta locali R0 e 21 test che provano i confini
  (import relativi/alias, built-in, librerie, tipi, I/O globale e file sconosciuti).
  TypeScript 6.0.3 è allineato alla compatibilità dichiarata di typescript-eslint.
- Completato `SNW-242`: quantità nominali immutabili, conversioni SI e rapporti
  espliciti fra dimensioni, somma/scala e errori di range. 27 test dedicati, 600 casi
  generati. API e limiti in ADR 0007. R2 resta in corso.
- Prossimo incremento: denaro su unità minime intere e provenienza dei prezzi;
  in seguito ledger e adapter R1.
  Le preferenze continuative e la ripartizione Sonnet sono `SNW-239`/`SNW-240`;
  dettagli in `docs/SONNET_HANDOFF.md`.
- La suite locale completa passa: 68 test, 1.600 casi generati, lint e typecheck.
  L'esito CI remoto
  non è leggibile: CONNECT 403 a `api.github.com`. L'aggiunta del dominio e le
  istruzioni install/start aggiornate sono salvate nella bozza dell'ambiente;
  salvarle nelle impostazioni e pubblicare per la configurazione riutilizzabile.
  Questo non impedisce il lavoro locale. Nessuna nuova credenziale richiesta.
- Verifica locale dalla radice: `pnpm install --frozen-lockfile`, `pnpm check`.
  Nel cloud: prima `source /workspace/sinew-tools/activate.sh`.
- Nessuna formula scientifica adottata, nessuna app o release pubblicata.

## Archivio — handoff precedente alla fase di sviluppo

I riferimenti a `engine2`, assenza di codice, autorizzazioni della vecchia
sessione e stato pubblico della repo descrivono la fase precedente e non vanno
assunti come stato corrente.

## Stato (27/10/2026)
- **Fase:** pre-V0. Audit e proposta completati e approvati a livello di direzione dall'utente ("fai tutto tu" sulle decisioni di progetto). Nessun codice.
- **Repo:** `iantomasi-nicola/engine2` (provvisoria, da rinominare `sinew`; oggi **pubblica**, l'utente la renderà privata). Contiene solo documentazione.
- **Branch:** `main` (primo push di sola documentazione).
- **AI attive:** 1 (questa sessione). Previsto al massimo 1 altra in parallelo.
- **Vecchio Engine:** `iantomasi-nicola/engine`, **non toccare**.

## Prerequisiti dell'utente (bloccano R0) — vedi `docs/SETUP.md`
| Cosa | Stato |
|---|---|
| Repo GitHub | Fatta (`engine2`) |
| GitHub App di Claude sulla repo | Collegata (la sessione ha accesso in scrittura) |
| Progetto Supabase `dev` e `prod` (UE) | **Da creare** |
| Account Cloudflare + progetto Pages provvisorio | **Da creare** |
| Secret GitHub (`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD_DEV/PROD`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) | **Da impostare** |
| Account intervals.icu di prova (sintetico) | **Da creare** |
| Backup del vecchio Engine | Fatto, fuori da ogni repo |

## Prossime azioni (in ordine)
1. **R-SCI** può partire subito, senza prerequisiti: revisione scientifica (vedi agenda in `docs/SCIENTIFIC_METHODS.md`).
2. **R1 Spike sync** (simulatore deterministico + confronto di alternative) può partire senza Supabase (solo test in locale).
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

**Leggere in quest'ordine:** `CLAUDE.md` → questo file → `docs/PRODUCT_SPEC.md` (decisioni dell'utente) → `docs/ROADMAP.md` → `docs/ARCHITECTURE.md` + `docs/adr/` → `docs/SCIENTIFIC_METHODS.md` → `docs/LEGACY_AUDIT.md` e `docs/LEGACY_MAP.csv`.

**Accesso:** la sessione deve avere in scope `iantomasi-nicola/engine2` (scrittura). Il vecchio Engine `iantomasi-nicola/engine` serve **solo in lettura** per recuperare conoscenza (cartella `docs/`: `PRODUCT_REQUIREMENTS.md`, `NUTRITION_*.md`, `BIA_PROPOSAL.md`, `BODY_COMPOSITION.md`, `review/AUDIT_2026-10-26.md`, `SECURITY_AUDIT.md`); non va modificato né pubblicato.

**Cosa è stato fatto in questa sessione:** audit del vecchio Engine, inventario Keep/Simplify/Later/Remove, proposta di architettura e roadmap, tre concept di identità (scelto **Sinew**), documentazione della repo, mappa dei requisiti (`LEGACY_MAP.csv`: 336 righe + 14 nuove). **Nessun codice, nessuna release.** Verificato: da una sessione AI si raggiungono le E-utilities di PubMed e il registro npm; i testi integrali degli editori spesso no.

**Cosa NON è stato fatto / è bloccato:**
- R0 è **bloccata** finché l'utente non crea i progetti Supabase dev/prod (UE), l'account Cloudflare + progetto Pages provvisorio e i secret GitHub (`docs/SETUP.md`).
- La repo è **pubblica**: l'utente la renderà privata. Non committare mai backup, chiavi o dati reali (`.gitignore` li blocca).
- Account intervals.icu di prova: da creare dall'utente (serve la sua email); poi generare file GPX/TCX/FIT sintetici.
- Obiettivi (goal) reali dell'utente: offerto il backup del vecchio Engine per ricavarli; se arriva, leggerlo solo nello scratchpad e ricavarne goal e una **fixture anonimizzata**, mai committare l'originale.
- Distanze/tempi di Sottozero (fine novembre 2026) e Stramilano (marzo 2027): da chiedere.

**Cosa fare per primo (senza prerequisiti dell'utente):**
1. **R-SCI**: revisione scientifica secondo l'agenda in `docs/SCIENTIFIC_METHODS.md` (PubMed via E-utilities). Compilare il registro con equazione, coefficienti, unità, PMID/DOI, popolazione, errore, limiti, alternative scartate e stato P/A/S. Una formula senza almeno l'abstract letto non entra. Partire da BMR/RMR, TEF, NEAT, EAT/MET (Compendium più recente), TDEE e calibrazione (famiglia Hall), BIA per atleti (candidato noto: Matias 2021, PMID 32770535, **da rileggere**).
2. **R1**: spike sul motore di sync (ADR 0002): simulatore deterministico con perdite, duplicati, riordini e orologi sballati + property test, **prima** del codice del motore; confronto con RxDB, PowerSync, ElectricSQL; si può fare in locale senza Supabase.
3. Quando l'utente completa il setup: **R0** (monorepo pnpm, CI, lint dei confini, PWA che si installa, deploy di anteprima su Cloudflare, budget di prestazioni).

**Richieste aperte verso l'utente (da riproporre se ancora senza risposta):** repo privata; riferimenti Supabase dev/prod (ref, URL, chiave publishable, regione); Cloudflare; secret GitHub (solo i nomi); account intervals.icu di prova; backup per i goal; distanze degli eventi.

**Regole di processo da ricordare:** commit atomici con Conventional Commits e push frequenti; branch `ai/<ruolo>/<task>` per il lavoro, `main` solo dopo CI verde (finché non c'è CI, solo documentazione); staging in autonomia, produzione solo con conferma dell'utente; Release Report in chat a ogni milestone; nessun force-push; 1–2 AI in parallelo senza toccare gli stessi pacchetti.

**Nota tecnica:** la palette Material 3 del concept si rigenera con `docs/brand/palette-gen.mjs` (seed rame `#B8641F`); la mappa `LEGACY_MAP.csv` è stata generata da `docs/PRODUCT_REQUIREMENTS.md` del vecchio Engine con regole scritte a mano (esito per ID): per aggiungere requisiti si modifica direttamente il CSV.
