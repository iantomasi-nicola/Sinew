# START_HERE — come riprendere il lavoro su Sinew (per ogni AI)

**Questo file basta da solo.** L'utente può dire solo: *«Leggi la repo e fai il lavoro.»* Tu leggi, ricostruisci lo stato dalla repo, scegli il compito giusto, lo prenoti, lo fai e lasci la repo pronta per la prossima AI. Se un'altra AI lavora nello stesso momento, vi coordinate con i file in `docs/claims/`.

## 0. Prompt da incollare (per strumenti che non leggono la repo da soli)
> Lavori su **Sinew**, PWA per atleti ibridi (repo GitHub `iantomasi-nicola/Sinew`). Non hai contesto: **la repo è la tua memoria**. Leggi `AGENTS.md`, `CLAUDE.md` e `docs/START_HERE.md` e segui la procedura che descrive: ricostruisci lo stato, scegli un compito non prenotato, prenotalo in `docs/claims/`, fallo con test, aggiorna handoff e backlog, committa e pusha sul tuo ramo. Rispondi in italiano, codice e commit in inglese. Non chiedermi nulla che si possa ricavare dalla repo.

## 1. Prima di tutto (2 minuti)
1. **Modello e effort**: applica `docs/MODEL_ROUTING.md` (modello meno costoso adeguato, mai oltre High, `Bro, imposta questo ora…` solo come ultima risorsa). Il modello predefinito è **Sonnet Medium** e si delega ai sub-agenti il modello adatto.
2. **Comunicazione**: aggiornamenti passo passo in italiano semplice (regola in `CLAUDE.md`). L'utente deve capire esattamente cosa fai.
3. **Dove sei**: `git fetch --all --prune`, poi `git branch -a` e `git log --oneline --all --graph -20`. **Il lavoro attivo sta su `claude/sinew-engine2-setup-0xhk4t`, molto avanti a `main`** (che è ferma alla sola documentazione e si aggiorna solo quando l'utente chiede una PR). Parti da quel ramo (o dal ramo indicato in `docs/AGENT_HANDOFF.md`), non da `main`.

## 2. Ricostruisci lo stato (leggi in quest'ordine, nell'ordine di importanza)
1. `CLAUDE.md` — regole permanenti (dati personali, ingegneria, scienza, design, git, pubblicazione).
2. `docs/AGENT_HANDOFF.md` — **stato corrente**, cosa è fatto, cosa è in corso, cose da chiedere all'utente, trappole note.
3. `scripts/claims.sh --fetch` — **chi sta facendo cosa adesso** (tutti i rami).
4. `docs/ROADMAP.md` — milestone, dipendenze, stato; `docs/PRODUCT_SPEC.md` — decisioni dell'utente.
5. Solo quando serve al compito: `docs/ARCHITECTURE.md` e `docs/adr/`, `docs/SCIENTIFIC_METHODS.md`, `docs/DESIGN_SYSTEM.md`, `docs/BRAND.md`, `docs/LEGACY_AUDIT.md`, `docs/LEGACY_MAP.csv` (backlog con un ID per requisito), `docs/SETUP.md`.
6. Verifica che la repo sia sana: `pnpm install && pnpm check` (lint, typecheck, test, build, peso, e2e nel browser; ~2 minuti). Se è rosso **prima** di aver toccato nulla, la prima cosa da fare è sistemare quello.

## 3. Scegli il compito (in quest'ordine)
1. **Se l'utente ha indicato un compito, quello.** (Le dipendenze si leggono in `docs/ROADMAP.md`; R4a, il server, non dipende da R3, mentre R4b, il client di sync, sì.)
2. **Lavoro lasciato a metà**: prenotazioni `in-progress`/`review` con `updated` vecchio o `abandoned` in `scripts/claims.sh`, e risultati di sub-agenti non ancora integrati (vedi handoff). Riprendi da lì solo se il proprietario è chiaramente fermo e l'utente lo conferma; altrimenti non toccarlo.
3. **Prossima milestone libera nella fetta di beta in corso** (`docs/ROADMAP.md` «Strategia di rilascio»: B1 → B5; la beta ha tutte le funzioni di V1, in forma minima ma intera) con le dipendenze soddisfatte e nessuna prenotazione sui suoi path. **Prima di iniziare esegui `git fetch --all --prune` e guarda il ramo di integrazione: `main` è ferma e NON è lo stato del progetto.** In alternativa, la prossima milestone libera sul percorso critico di `docs/ROADMAP.md` con le dipendenze soddisfatte e nessuna prenotazione sui suoi path. L'elenco ordinato dei prossimi compiti è in `docs/AGENT_HANDOFF.md`.
4. Voci del backlog `docs/LEGACY_MAP.csv` con milestone vicina.
Non iniziare mai un compito **bloccato** (dipendenza non fatta, prerequisito dell'utente mancante): dillo e scegli il successivo.

## 4. Prenota, lavora, chiudi
1. **Prenota**: crea `docs/claims/<id>.md` (formato in `docs/claims/README.md`), committa e **pusha subito** sul tuo ramo. Ramo: `ai/<ruolo>/<compito>`; **se la sessione ti assegna un ramo (es. `claude/…`), usa quello**: l'assegnazione prevale sulla convenzione. **Mai force-push, mai riscrivere la storia.**
2. **Lavora** con le regole di `CLAUDE.md`: TypeScript strict, dominio puro, ogni dato che entra passa da Zod, un bug = prima un test che lo riproduce, nessun codice morto né TODO senza voce di backlog, CSS Modules con token, nessun segreto o dato personale. Commit piccoli, Conventional Commits in inglese, push frequenti.
3. **Delega** quello che conviene a sub-agenti (worktree isolati, nessun push, report in italiano): vedi `docs/MODEL_ROUTING.md`. **Rileggi sempre il loro diff e rilancia i controlli** prima di integrare.
4. **Verifica davvero**: `pnpm check` verde; per la UI guardala nel browser a 390/820/1440 px (Playwright è già nel repo: `tools/e2e`); per i numeri scientifici, test a doppio calcolo.
5. **Chiudi**: aggiorna `docs/AGENT_HANDOFF.md` (stato, prossimi compiti), `docs/ROADMAP.md` (stato milestone), `docs/LEGACY_MAP.csv` (nuove richieste dell'utente **subito**, con milestone), la tua prenotazione (`done`, con note). Pubblicazione: staging in autonomia a CI verde (si fa da solo con un push sul solo ramo di integrazione; gli altri rami non pubblicano); **produzione solo con conferma esplicita dell'utente**; **Release Report in chat** a ogni milestone (modello in `docs/RELEASE_NOTES.md`).
5. **Limite di sessione in arrivo**: commit `wip:` subito, handoff aggiornato, prenotazioni aggiornate. Le copie locali non pushate (worktree dei sub-agenti) **si perdono**: integra o pusha prima.

## 5. Lavorare in contemporanea con un'altra AI
- **Ogni compito ha un solo proprietario** (`docs/claims/`). Due AI non toccano mai gli stessi pacchetti/cartelle (`paths` nella prenotazione).
- Prima di iniziare e prima di ogni push importante: `scripts/claims.sh --fetch`. Se vedi una prenotazione che si sovrappone alla tua, **fermati** e scegli altro.
- File condivisi: modifica poco e **appendi in fondo** (`LEGACY_MAP.csv`); `pnpm-lock.yaml` si rigenera con `pnpm install`, mai a mano; `AGENT_HANDOFF.md` aggiornalo solo nelle sezioni tue.
- **Contratti stabili**: l'API pubblica di `packages/domain` e gli schemi Zod sono il contratto tra pacchetti; un cambio passa da ADR e lo dici all'utente.
- Per integrare lavoro di un altro ramo: `git fetch`, rileggi il diff, `git cherry-pick` o merge sul **tuo** ramo (mai sul suo), rigenera il lockfile, `pnpm check`.
- Non esiste un canale di messaggi tra AI: **la comunicazione è la repo** (prenotazioni, handoff, commit). Scrivi note chiare lì.

## 6. Cosa chiedere all'utente (solo ciò che manca davvero)
La lista aggiornata è in `docs/AGENT_HANDOFF.md` → «Da chiedere/dire all'utente». Non chiedere ciò che sta nella repo. Una domanda alla volta, con una raccomandazione.

## 7. Limiti e divieti
- **Se non sei l'AI principale (qualunque altra AI o sessione)**: i tuoi limiti sono in `docs/AI_BOUNDARIES.md` (file riservati, scienza, sync, sicurezza, pubblicazione) e sono controllati in CI sui rami `ai/codex/**`.
- **Vecchio Engine** (`iantomasi-nicola/engine`): solo lettura per recuperare conoscenza; non si modifica, non si pubblica, nessun codice si copia senza decisione.
- **Segreti e dati personali**: mai in git, in chat, in log o nei test (backup reali, chiavi API, token, password, `service_role`). Le fixture sono sintetiche. Le chiavi dell'utente restano sul suo dispositivo.
- **Produzione, migrazioni sui progetti Supabase reali, PR, merge su `main`**: solo su richiesta/conferma esplicita dell'utente.
- Il progetto Supabase del vecchio Engine non si usa mai nei test.

## 8. Trappole note (risparmiano ore)
- **TypeScript 5.9.3 in tutto il monorepo**: `typescript-eslint` non supporta TS 7 (SNW-245).
- **Vitest uno pacchetto alla volta** (`--workspace-concurrency=1`): in parallelo si contendono la cache.
- **jsdom 29.1.1**: la 30 richiede Node ≥ 22.22.2.
- **@material/material-color-utilities 0.3.0**: la 0.4.0 non gira con Node puro.
- **Playwright 1.63.0** coincide con il browser preinstallato nelle sessioni cloud; il generatore dei token si lancia con `node src/build.ts` (Node ≥ 22.18).
- **GitHub Actions**: sono ammesse solo azioni di `iantomasi-nicola` e di GitHub; niente azioni di terzi (pnpm si abilita con corepack). I workflow lanciabili a mano esistono solo se il file è su `main`.
- **Dalla sessione cloud** il proxy blocca `pages.dev`, i siti di documentazione degli editori e NCBI diretto; PubMed si legge tramite il connettore dedicato. Non provare a «aggirare» il proxy.
- **`pkill -f <pattern>`** nel comando bash uccide il comando stesso: usa il PID salvato.
- **Versioni delle dipendenze**: esatte e pubblicate da almeno 14 giorni (Dependabot ha il cooldown).
- **Mai un test che passa a volte**: indaga (è già capitato e dietro c'era un bug reale nell'orologio HLC).
- **Cosa guardare davvero, non dedurre**: due difetti di layout sono stati trovati solo guardando gli screenshot. Per ogni schermata nuova, aprila.
