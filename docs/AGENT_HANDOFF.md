# AGENT_HANDOFF — stato corrente e passaggio di consegne

Aggiornare questo file a **ogni** commit significativo e prima di un limite di sessione. Un'altra AI deve poter riprendere senza ricostruire il contesto.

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
