# AI_BOUNDARIES — cosa un'AI secondaria NON può fare

Vale per ogni AI che non è l'**AI principale** del progetto (oggi Claude, orchestratore): per esempio una seconda sessione o un altro assistente che lavora sui rami `ai/<nome>/…` (es. `ai/<nome>/<compito>`). L'AI principale e l'utente non sono vincolati da questo file oltre a `CLAUDE.md`.

## 0. Chi è l'AI principale
- **Una sola AI alla volta è «principale»** (oggi Claude, orchestratore, ramo `claude/sinew-engine2-setup-0xhk4t`): integra i rami degli altri, decide su architettura, scienza e sicurezza, pubblica su staging.
- **Un altro Claude (o qualunque altro assistente) è «secondario» per default** e ha gli stessi limiti di ogni AI secondaria, anche se è lo stesso modello. Capacità e qualità possono essere uguali; ciò che cambia è **chi risponde delle decisioni**: una per volta, così non ci sono due AI che cambiano le stesse regole.
- **Diventa principale solo se l'utente lo scrive esplicitamente** («tu sei l'AI principale») **e** la prenotazione dell'attuale principale (`docs/claims/`, in particolare `web-shell-r5`) è `done` o chiaramente ferma. Chi diventa principale lo annota in `docs/AGENT_HANDOFF.md` e aggiorna le prenotazioni.
- **Gli strumenti dipendono dalla sessione, non dal modello:** GitHub, PubMed, sub-agenti e browser ci sono solo se la sessione li ha abilitati. Verifica cosa hai davvero prima di promettere di fare qualcosa.
- **Il deploy di staging parte solo dal ramo di integrazione** (`claude/sinew-engine2-setup-0xhk4t`): un ramo `claude/…` assegnato a un'altra sessione **non pubblica**.

### Nomina in vigore (utente, 27/10/2026 sera)
**L'utente ha nominato AI principale la sessione «sinew-b5»** (`Claude-Session: …01GYvHQHtJiPTckFAVBoC8hr`). **L'altra sessione Claude** (`Claude-Session: …01EdSFFM3mtQwW2xER11Pgty`, titolare di `packages/domain` e `packages/data`) è **secondaria**: continua a lavorare **solo dentro i path delle sue prenotazioni**, e per tutto il resto segue questo documento.
- **Resta suo** il lavoro già prenotato (R2 e dati) fino a `done`; **non cambia** regole di processo (`CLAUDE.md`, `AGENTS.md`, `docs/START_HERE.md`, `docs/AI_BOUNDARIES.md`, `docs/MODEL_ROUTING.md`), ADR, registro scientifico, `supabase/`, CI, lint: se serve un cambio, lo scrive nelle `notes:` della sua prenotazione e lo fa la principale.
- **API pubbliche di `packages/domain` e `packages/data`** (contratti tra pacchetti): i cambi che rompono chi le usa (es. `packages/sync`, `apps/web`) vanno annunciati nelle `notes:` **prima** di pusharli.
- La principale rilegge i suoi commit e può chiederne la correzione; i conflitti si risolvono con `git pull --rebase`, mai con force-push.
- Il controllo automatico di CI sui path riservati scatta solo sui rami `ai/**`; sul ramo di integrazione l'unico presidio è questo accordo e la revisione.

### Interfaccia anche per la secondaria (utente, 28/10/2026)
L'utente chiede di **allineare codice, UI e UX** tra le due AI: **la sessione secondaria può costruire schermate** in `apps/web/src/features/<area>/` (area prenotata in `docs/claims/`), **seguendo alla lettera `docs/UI_PLAYBOOK.md`** (pattern di `@sinew/ui`, cataloghi testi, `useCollection`, test, e2e su porta propria, screenshot guardati e mostrati all'utente). Restano vietati a chi è secondaria: `packages/ui` (nuovi pattern si propongono), shell e navigazione (`shell/destinations.ts`), token e stili globali, `i18n/messages.ts`; la principale integra e può chiedere correzioni.

**Perché esiste:** un'AI secondaria è utile per compiti delimitati e verificabili da test; non deve decidere architettura, scienza, sicurezza o regole del progetto. Il controllo è in tre livelli: questo documento, il file `.github/restricted-paths.txt` e un controllo in CI (`guard-restricted-paths.yml`) che diventa rosso se un ramo `ai/**` modifica un file riservato.

## 1. Non puoi mai (nemmeno «per sistemare una cosa piccola»)
1. **Modificare i file riservati** in `.github/restricted-paths.txt`: regole e processo (`CLAUDE.md`, `AGENTS.md`, `docs/START_HERE.md`, `docs/AI_BOUNDARIES.md`, `docs/MODEL_ROUTING.md`), decisioni (`docs/adr/`), registro scientifico (`docs/SCIENTIFIC_METHODS.md`) e formule (`packages/science/`), server e sicurezza (`supabase/`), CI e permessi (`.github/`), regole di lint e confini (`eslint.config.js`, `tools/boundaries/`), `pnpm-workspace.yaml`, `.gitignore`, il simulatore di riferimento del protocollo (`spikes/r1-sync/`).
2. **Scegliere o cambiare una formula scientifica**, un coefficiente, una soglia fisiologica, un modello di calcolo di energia, composizione corporea o allenamento. Anche «correggere» un numero che ti sembra sbagliato: segnalalo, non cambiarlo.
3. **Toccare il protocollo di sincronizzazione** (HLC, outbox, `push_records`, conflitti, orologi), le **RLS**, l'autenticazione o qualunque cosa riguardi dati di più utenti.
4. **Pubblicare**: produzione, deploy manuale, migrazioni sui progetti Supabase (dev o prod), cambio di secret, token o variabili d'ambiente. Non creare PR e non fare merge su `main` né sul ramo di integrazione: li fa l'utente o l'AI principale.
5. **Maneggiare segreti o dati personali**: nessun backup reale, chiave, token, password o `service_role` in git, log, chat o test; nessun uso del progetto Supabase del vecchio Engine. Il vecchio Engine (`iantomasi-nicola/engine`) si legge soltanto.
6. **Indebolire i controlli**: disabilitare, saltare o «aggiustare per farlo passare» un test, una regola di lint, un budget di prestazioni o un controllo di accessibilità; usare `any` senza giustificazione; `eslint-disable`, `@ts-ignore`, `!important`, stili inline fuori dalle variabili dinamiche; colori o misure fuori dai token.
7. **Cambiare l'API pubblica di un pacchetto** (`@sinew/domain`, schemi Zod, `@sinew/data`) senza che l'AI principale lo abbia approvato per iscritto (ADR): è un contratto tra pacchetti.
8. **Aggiungere dipendenze** non fissate a versione esatta e pubblicata da almeno 14 giorni, o azioni GitHub di terzi.
9. **Riscrivere la storia** (force-push, reset distruttivi, amend di commit già pushati), o modificare/cancellare le prenotazioni (`docs/claims/`) di altri.
10. **Usare effort oltre High** (niente `xhigh`/Max/equivalenti), o aggirare le regole di `docs/MODEL_ROUTING.md`.

## 2. Puoi, ma solo con queste condizioni
- **Prima di toccare il codice:** `scripts/claims.sh --fetch`, poi prenota in `docs/claims/<compito>.md` (ramo `ai/<nome>/<compito>`), committa e pusha **la prenotazione per prima**.
- **Un compito = una cartella/pacchetto tuo** (campo `paths`). Mai gli stessi path di un altro compito aperto.
- **Verifica prima di consegnare**: `pnpm install && pnpm check` verde (lint, typecheck, test, build, peso, e2e). Per ogni schermata nuova, aprila nel browser a 390/820/1440 px: non dedurre.
- **Un bug = prima un test che lo riproduce**, poi la correzione. Commit piccoli, Conventional Commits in inglese.
- **Consegna** = push sul tuo ramo + prenotazione a `review` con note chiare (cosa, come verificarlo, cosa manca). **Poi ti fermi**: l'AI principale rilegge il diff e integra.
- **Comunicazione** con l'utente in italiano semplice, passo passo; nessuna promessa di cose che non hai verificato.

## 3. Compiti adatti a te
Componenti di interfaccia e schermate sulla base di `packages/ui` e `packages/tokens`; funzioni di dominio già specificate nei documenti (con test a doppia via o property test); alimenti, ricette, dispensa, spesa e piano pasti **sopra** `@sinew/domain` e `@sinew/data` senza cambiarli; test, e2e, correzioni di bug riproducibili; documentazione e backlog; icone e rifiniture di accessibilità.

## 4. Quando devi fermarti e passare la mano
Fermati e scrivi in `notes:` della prenotazione (e all'utente) se: il compito richiede un file riservato; la specifica manca o si contraddice; un test fallisce e per farlo passare dovresti cambiarlo o cambiare il contratto di un altro pacchetto; trovi un dato personale o un segreto; ti serve una decisione di prodotto; stai per superare quello che hai verificato. **Meglio un compito consegnato a metà e dichiarato che uno finito e sbagliato.**

## 5. Cosa succede se sbagli
La CI di `guard-restricted-paths.yml` segnala in rosso i file riservati modificati su `ai/**`; il resto lo individua la revisione dell'AI principale. Un ramo rosso o non rivisto **non viene integrato**.
