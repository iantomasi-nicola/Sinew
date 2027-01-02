# PRODUCTION — runbook della 1.0 (SNW-2104)

**Questo documento è solo di istruzioni.** Niente di ciò che descrive è stato applicato, creato o contattato: nessun progetto Supabase di produzione esiste ancora, nessun dominio è stato comprato, nessun segreto di produzione è stato generato. **La produzione si pubblica solo con la conferma esplicita dell'utente** (CLAUDE.md). L'utente ha già detto «sì» al collegamento del progetto Supabase di produzione *dopo il collaudo*: questa è la procedura da eseguire in quel momento, non prima.

Regole fisse per tutti i passi: nessun segreto in git, in chat, nei log o nei test; i segreti stanno **solo** in GitHub Secrets, Supabase e Cloudflare (e nel gestore di password dell'utente); la `service_role` di Supabase non esce mai dalla console; il progetto Supabase del vecchio Engine non si tocca. Per il contesto dei passi già fatti in dev/staging: `docs/SETUP.md`, `docs/CI.md`, `supabase/README.md`.

## 0. Prerequisiti (tutto deve essere vero prima di iniziare)
- Collaudo dell'utente concluso (`docs/ACCEPTANCE.md`) e conferma scritta «pubblica in produzione».
- CI verde sul commit da pubblicare, comprese le prove su dispositivi (§8) e il job `matrix` dell'ultima notte.
- Una versione/tag deciso (es. `v1.0.0`), il Release Report preparato (modello in `docs/RELEASE_NOTES.md`), il piano di rollback letto (§6).
- 2FA attiva su GitHub, Supabase, Cloudflare e sul registrar del dominio; gestore di password pronto.

## 1. Progetto Supabase di produzione (regione UE)
Dove: console Supabase (https://supabase.com/dashboard). Chi: l'utente (serve il suo account); l'AI prepara solo i comandi.
1. *New project* nell'organizzazione esistente, nome `sinew-prod`, **regione UE** (Frankfurt `eu-central-1`, o la più vicina UE; i dati personali di salute restano nello Spazio economico europeo). Piano: valuta **Pro** per la produzione (i progetti Free vanno in pausa dopo un periodo senza attività e non hanno backup giornalieri scaricabili: vedi §5).
2. Genera una **password del database** forte; salvala **solo** nel gestore di password e nel secret `SUPABASE_DB_PASSWORD_PROD` (§2).
3. *Authentication → Providers*: solo **Email**. *Authentication → Settings*: **disattiva le nuove registrazioni** («Allow new users to sign up» off); gli utenti si creano a mano da *Authentication → Users → Add user*. Imposta la durata minima della password a 12 e abilita la protezione dalle password trapelate dove il piano lo consente. Se si invia email, configura un SMTP proprio (il mittente integrato ha limiti bassi).
4. *Project Settings → API*: annota **solo** Project URL, project ref e chiave **publishable**. La `service_role` **non** si copia da nessuna parte. Valuta di abilitare *Network restrictions* e *SSL enforcement* (Database → Settings).
5. *Storage*: il bucket `food-photos` lo crea la migrazione (§3); non crearlo a mano.
6. *Settings → General*: attiva le notifiche dei limiti di utilizzo all'indirizzo dell'utente.

## 2. Chiavi e segreti: dove vanno
| Nome | Cos'è | Dove vive | Chi lo legge |
|---|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | token personale della CLI (account) | GitHub Secrets (ambiente `production`) | workflow di migrazione |
| `SUPABASE_DB_PASSWORD_PROD` | password del database prod | GitHub Secrets (`production`) + gestore di password | `supabase link/db push` |
| `PROD_PROJECT_REF` | ref del progetto prod (non segreto, ma lo tiene l'ambiente) | GitHub Environment variable `production` | workflow |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | URL e chiave **pubblica** del progetto prod | GitHub Environment variables `production` (non segrete: finiscono nel bundle) | build di produzione |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | già presenti per lo staging | GitHub Secrets | deploy |
| `service_role` | chiave amministrativa | **mai fuori dalla console Supabase** | nessuno |
Le chiavi dell'utente (AI, intervals.icu, bind key della bilancia) restano **solo sul dispositivo**, mai nel server né nella CI.
- Crea in GitHub un **Environment `production`** (*Settings → Environments*) con *Required reviewers* = l'utente: ogni job che lo usa aspetta la sua approvazione manuale. I segreti di produzione vanno in quell'ambiente, non nei secret di repository: così un ramo `ai/**` non li vede mai.
- **Attenzione, differenza con lo staging:** oggi la CI costruisce **una** build (con `apps/web/.env` = progetto dev) e lo staging pubblica quell'artefatto. Le due variabili `VITE_SUPABASE_*` entrano nel bundle **a tempo di build**, quindi la produzione richiede **una build separata** con i valori prod (stesso commit, stesso lockfile). Questo rompe il principio «si pubblica l'artefatto provato»: compensalo con (a) lo stesso SHA già verde, (b) la matrice e il controllo `pnpm --filter @sinew/web budget` sulla build prod, (c) uno smoke manuale post-deploy (§7). Il workflow è `.github/workflows/deploy-production.yml` (SNW-2109, scritto, **mai eseguito**): vedi §4b. Il lavoro di creare il workflow `deploy-production.yml` (manuale, `workflow_dispatch`, ambiente `production`, build con le variabili prod) è registrato in backlog (SNW-2109) e **non è stato scritto né attivato**.

## 3. Migrazioni
Le migrazioni sono in `supabase/migrations/` (oggi `records` + `food_photos_storage`); le applica la Supabase CLI. Ordine e cautele:
1. **Prima** sul progetto dev (già automatico: `migrate-dev.yml`) e verifica `bash supabase/tests/run.sh` verde.
2. Su prod, a mano o con un workflow con approvazione: `npx supabase@2.119.0 link --project-ref <PROD_REF>` quindi `npx supabase@2.119.0 db push --dry-run` (**leggi l'elenco**: deve contenere solo le migrazioni attese) e solo poi `db push`.
3. Verifica nella console: tabelle `records` e `record_history` con RLS attiva, funzioni `push_records`/`pull_records`/`purge_record_history`, bucket `food-photos` privato (256 KB, WebP/JPEG), nessuna policy per `anon`.
4. Una migrazione non si modifica dopo l'applicazione: un cambio è una **nuova** migrazione (e un test). Le migrazioni distruttive non partono mai da CI senza revisione.
5. Dati: la prod parte vuota. L'utente crea il proprio account, poi collega il dispositivo (flusso «Collega»): scegliendo di **caricare** i dati locali, l'app crea prima un punto di ripristino; il backup completo dell'utente va comunque esportato da Impostazioni prima del collegamento.

## 3b. Funzioni Edge (`recipe-import`, SNW-169)
Il codice è in `supabase/functions/` (la logica è TypeScript puro con dipendenze iniettate, provato in Node; solo `recipe-import/index.ts` usa Deno). **Non è mai stato eseguito su Supabase vero.** Procedura, dopo le migrazioni (§3: serve `consume_recipe_import_quota`, migrazione `20261224120000`):
1. `npx supabase@2.119.0 functions deploy recipe-import --project-ref <PROD_REF> --use-api --import-map supabase/functions/deno.json` (su Fedora il bundling locale fallisce con «entrypoint path does not exist»; senza `--import-map` fallisce con «Relative import path»; verifica JWT lasciata **attiva**, è il comportamento predefinito: non usare `--no-verify-jwt`). Da fare solo con la conferma dell'utente, come ogni passo di produzione; prima sul progetto dev.
2. Nessun segreto da impostare: `SUPABASE_URL` e `SUPABASE_ANON_KEY` sono forniti dalla piattaforma alla funzione.
3. Prove da fare a mano subito dopo (non automatizzabili senza il progetto vero): (a) senza `Authorization` → 401; con la sola chiave anonima → 401; (b) con un utente vero e un indirizzo di ricetta pubblico → 200 con `kind`/`text`/`host`; (c) `http://169.254.169.254/` e un nome che punta a un IP privato → 400 `forbidden-host`; (d) la 21ª richiesta in un'ora → 429; (e) la risposta al preflight CORS dal dominio dell'app; (f) i log della funzione non contengono l'indirizzo letto più del necessario; (g) la CSP: la chiamata va allo stesso host Supabase già ammesso, nessuna violazione.
4. Rollback: ridistribuire la versione precedente della funzione (`functions deploy` dal commit/tag precedente) o eliminarla (`supabase functions delete recipe-import`): l'app torna a dire «incolla il testo».
5. Costi: sul piano Free le chiamate alle funzioni sono limitate dal piano; il limite per utente (20/ora) protegge anche quello.

## 3c. Hardening del server (SNW-2001, 2002, 2110, 2401, 2501): cosa è provato e cosa resta da fare dal vivo
**Fatto e provato in locale** (Postgres locale con `supabase/tests/run.sh`, test Node/Vitest con finti, e2e con server finto):
- Migrazione `20261225100000_sync_quota`: tabella `sync_limits` (200 000 record e 120 invii/minuto per account, modificabili solo dal proprietario), `push_records` rifiuta per intero con `PT413` (`quota-rows`) o `PT429` (`rate-limited`). Le foto avevano già la quota (500 MB).
- Migrazione `20261225110000_purge_schedule`: job pg_cron `sinew-purge-record-history`, ogni giorno alle 03:17 UTC; senza pg_cron non fa nulla (avviso).
- Funzione Edge `delete-account` e schermata `/settings/delete-account` (da Account › «Elimina l'account…»), due conferme + parola.
- `recipe-import`: ricontrollo del nome dopo la richiesta contro il DNS rebinding.

**Da eseguire dal vivo (l'utente, con la sua conferma, prima sul progetto dev, poi sulla produzione):**
1. Applicare le migrazioni (§3). Su Supabase: *Database › Extensions › pg_cron* attivo (la migrazione prova ad attivarlo da sola). Controllare: `select jobname, schedule, active from cron.job;` mostra `sinew-purge-record-history`; dopo la prima notte `cron.job_run_details` senza errori (SNW-5802).
2. Quota e frequenza: da un account di prova (mai l'account vero) abbassare temporaneamente `update public.sync_limits set max_calls_per_minute = 3;` (come proprietario, dal SQL editor), lanciare 4 sincronizzazioni e controllare che l'app mostri «Troppi tentativi», poi **ripristinare 120**. Controllare che PostgREST risponda 429/413 con `code` `PT429`/`PT413` e che l'app non perda nulla (SNW-5800).
3. `npx supabase@2.119.0 functions deploy delete-account --project-ref <REF> --use-api --import-map supabase/functions/deno.json` (verifica JWT **attiva**). Nessun segreto da impostare: `SUPABASE_SERVICE_ROLE_KEY` è fornita dalla piattaforma alla funzione e non va mai copiata altrove. Prova su un account **di prova** con una foto: senza token → 401; con un corpo diverso da `{"confirm":"delete-my-account"}` → 400; con la conferma → 200, la cartella `food-photos/<uid>` è vuota, l'utente non c'è in *Authentication › Users*, i record non ci sono più (SNW-5801). Non provarla mai sull'account vero.
4. Dopo la cancellazione di un account, gli altri dispositivi collegati restano con la copia locale e non si sincronizzano più: è nel testo dell'avviso.
5. `recipe-import`: residuo DNS rebinding dichiarato (SNW-5803); non c'è prova dal vivo possibile senza un DNS ostile.
6. La procedura manuale del §12 («Cancellare un account») resta valida solo se `delete-account` non è distribuita.

## 4. Dominio e deploy Cloudflare Pages di produzione
1. Il progetto Pages `sinew` esiste già (lo staging pubblica sul ramo `staging`). La produzione è il ramo di produzione di Pages (`main` nel comando di creazione): **stesso progetto, ramo diverso**; il dominio personalizzato si assegna a quel ramo.
2. Dominio: scegliere e acquistare (decisione dell'utente). *Pages → sinew → Custom domains → Set up a domain*; se il DNS è su Cloudflare il CNAME è automatico, altrimenti aggiungi il CNAME indicato. Attendi il certificato TLS; attiva *Always use HTTPS* e HSTS dopo la prima verifica.
3. Gli header (CSP rigorosa, `Permissions-Policy`, ecc.) sono in `apps/web/public/_headers` e vanno col deploy. **Controllo prima di pubblicare:** la `connect-src` ammette `https://*.supabase.co` (copre il progetto prod); se si usa un dominio personalizzato per Supabase va aggiunto. Dopo il deploy verifica gli header con `curl -sI https://<dominio>/` e con la console del browser (nessuna violazione CSP).
4. Comando di pubblicazione (da eseguire solo dal workflow di produzione approvato, non a mano): `wrangler pages deploy dist --project-name sinew --branch main --commit-hash "$GITHUB_SHA"`.
5. `sw.js` ha `Cache-Control: no-cache`: dopo il deploy i dispositivi ricevono l'aggiornamento al successivo avvio e il pulsante «Controlla aggiornamenti» lo mostra. La PWA installata su iPad si aggiorna alla riapertura.
6. Il dominio vecchio (`*.pages.dev`) resta valido: non rimuoverlo finché l'utente non conferma che i dispositivi usano il nuovo.

### 4b. Il workflow `deploy-production.yml`
Si avvia **solo a mano** (Actions › Deploy production › Run workflow, dal ramo di integrazione o da `main`). Prerequisiti, una volta: ambiente GitHub `production` con *Required reviewers* = l'utente e (consigliato) *Deployment branches* limitato ai due rami ammessi; variabili dell'ambiente `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (pubbliche), opzionale `PAGES_PROJECT` (predefinito `sinew`); segreti `CLOUDFLARE_API_TOKEN` e `CLOUDFLARE_ACCOUNT_ID` **nell'ambiente** (non quelli di repository, che restano per lo staging).
1. **Campi:** `confirm` = `PUBBLICA IN PRODUZIONE` (digitato); `version` = `v1.0.0` (non deve esistere), oppure, per un rollback, `rollback_to` = tag precedente e `version` vuoto.
2. **gate** (nessun segreto): conferma, ramo ammesso, versione valida e libera, e CI **verde sullo stesso commit** (lint, typecheck, test, build, 4 shard e2e, SQL). Senza risposta non si pubblica.
3. **publish** aspetta l'approvazione dell'utente; poi: build **separata** con i valori di produzione (hanno la precedenza sul `.env` committato, che è il dev), budget, `scripts/check-prod-bundle.mjs` (l'host di produzione c'è; l'host dev e ogni chiave `service_role`/`sb_secret_` mancano, `_headers` compreso), smoke test (`smoke`, `sync`, `recipes-import`) sulla build di produzione servita da `vite preview` con il Supabase **finto** dei test, deploy su Cloudflare Pages (ramo `main`, dominio `pages.dev`), controllo dal vivo di pagina, header e `sw.js`.
4. **finish:** tag annotato (non per i rollback) e **Release Report** nel riepilogo del job (modello di `docs/RELEASE_NOTES.md`), con stato «pubblicata / in attesa di collaudo».
5. **Rollback:** a) rapido, pannello Cloudflare (§6); b) da workflow, `rollback_to` = tag precedente: ricostruisce quel commit con i valori di produzione, passa gli stessi controlli e lo ripubblica; i dati non sono nella build.
**Non provato** (nessuna esecuzione reale): sintassi e tipi sì (actionlint), ma non i permessi dell'ambiente, la lettura delle variabili di ambiente, i nomi esatti dei controlli di CI, l'estrazione dell'indirizzo dall'output di wrangler, `git push` del tag con il `GITHUB_TOKEN`, il riepilogo. Alla prima esecuzione leggere il log passo per passo. Le azioni sono fissate per SHA come negli altri workflow.

## 5. Backup e retention
- **Database Supabase**: piano Pro = backup giornalieri (7 giorni) e, opzionalmente, **Point-in-Time Recovery**. Sul piano Free non c'è un backup scaricabile affidabile: in quel caso il backup è quello dell'app (sotto) più un `pg_dump` periodico fatto dall'utente (`supabase db dump` richiede la password DB: mai in CI condivisa). Decisione dell'utente: Pro sì/no prima della 1.0.
- **Backup dell'app**: Impostazioni → Esporta backup (file con checksum). Raccomandato prima di ogni aggiornamento maggiore e ogni mese; l'app tiene i punti di ripristino locali di ogni «Ripristina».
- **Storico del server** (`record_history`): `purge_record_history(interval '30 days')` è pianificata ogni giorno con pg_cron dalla migrazione `20261225110000` (§3c: verificare `cron.job` dal vivo, SNW-5802). Senza pg_cron lo storico di chi scrive si pulisce comunque a ogni invio.
- **Foto**: bucket `food-photos`; non rientrano nel backup normale dell'app, solo nel «Backup completo». Una copia periodica degli oggetti (console Storage) è una scelta dell'utente.
- **Tombstone**: non si ripuliscono mai (limite noto in `supabase/README.md`).
- **Prova di ripristino**: prima della 1.0, ripristinare un backup in un progetto Supabase **di prova** e in un browser pulito; annotare tempi e risultato in `docs/ACCEPTANCE.md`. Un backup mai ripristinato non è un backup.

## 6. Rollback
| Cosa è andato storto | Azione | Tempo |
|---|---|---|
| Il front-end pubblicato è difettoso | Cloudflare Pages → sinew → *Deployments* → il deploy buono precedente → *Rollback to this deployment* (o ridistribuire il commit precedente). I dati sono nel dispositivo e nel server, non nella build | minuti |
| Un aggiornamento del service worker blocca l'app | Pubblicare subito una build corretta (`sw.js` è `no-cache`); chi è bloccato può svuotare i dati del sito *senza* perdere i dati se la sync è attiva (verificare prima: indicatore «dati al sicuro») | minuti |
| Una migrazione SQL rovina lo schema | Non si «annulla» una migrazione: si scrive una migrazione correttiva e si applica; se i dati sono danneggiati, ripristino da backup/PITR (§5) sul progetto, dopo aver fermato le scritture (disattivare i collegamenti dei dispositivi o mettere il progetto in sola lettura) | ore |
| Il codice più vecchio trova un database locale più nuovo | È già gestito: l'app **rifiuta** di aprirlo (`newer-than-code`), non tocca nulla e chiede di aggiornare (testato in `packages/data`). Dopo un rollback del front-end che precede una migrazione IndexedDB, **non** cancellare i dati del sito | — |
| Chiave compromessa | Vedi §9 | subito |
Il rollback non è mai automatico: lo decide l'utente (o lo propone l'AI con la causa).

## 7. Checklist
### Pre-release (tutte spuntate prima di chiedere la conferma finale)
1. `main`/ramo di rilascio verde: lint, typecheck, unit test, build + budget (JS ≤ 110 KB), e2e (4 shard), audit Lighthouse (performance ≥ 0,85, accessibilità ≥ 0,95), Supabase, simulatore.
2. Job `matrix` dell'ultima notte verde (motori e profili in `docs/CI.md`); se rosso, il motivo è noto e accettato per iscritto.
3. Collaudo sui dispositivi reali (§8) fatto e annotato in `docs/ACCEPTANCE.md`.
4. Migrazioni: `--dry-run` su prod letto e coerente con quelle provate su dev.
5. Variabili `VITE_SUPABASE_*` di produzione impostate nell'ambiente `production`; nessun valore dev nella build prod (cerca nel bundle il `project ref` di dev: `grep -r <ref-dev> apps/web/dist` deve dare zero risultati).
6. Backup completo dell'utente esportato e verificato (ripristino di prova).
7. Release Report pronto, rollback letto, tag deciso.
8. Conferma esplicita dell'utente, per iscritto, in chat.
### Post-release (entro 30 minuti dal deploy)
1. `https://<dominio>/` si apre, titolo e shell corretti, nessun errore in console, header presenti (`curl -sI`).
2. Accesso con l'account dell'utente; il flusso «Collega» mostra il conteggio dei record e **non** scrive finché l'utente non conferma.
3. Una scrittura (es. un peso) sul telefono compare sull'iPad entro il ciclo di sync, e viceversa; indicatore «dati al sicuro».
4. Modalità aereo: ricaricare la PWA, aprire Oggi, Piano, Spesa; modificare qualcosa; riattivare la rete: la modifica arriva.
5. Aggiornamento del service worker: da una versione precedente installata, «Controlla aggiornamenti» porta alla nuova.
6. Console Supabase: nessun picco di errori 4xx/5xx; log di Auth senza tentativi sospetti.
7. Annotare nel Release Report: SHA, URL, ora, esito; poi «pubblicata / in attesa di collaudo», mai «approvata» da sola.

## 8. Cosa la matrice automatica NON può provare (da fare a mano sui dispositivi reali)
La suite `matrix` (Playwright; `docs/CI.md`) prova ogni rotta principale su motori e profili emulati: nessun errore in console, nessuno scorrimento laterale, axe pulito, bersagli ≥ 44 px, apertura offline dopo il primo caricamento, safe-area (Chromium). **Non può provare:**
- **Web Bluetooth e la bilancia S400** (bind key, lettura reale, permessi di Chrome): serve il Pixel 9a con la bilancia vera. Playwright non offre Web Bluetooth; i test usano un finto (`fake-bluetooth.ts`) che prova il decoder, non la radio.
- **Fotocamera reale e lettore di codici a barre** con luce vera, messa a fuoco e permessi: i test usano una telecamera finta con immagini note.
- **Installazione della PWA su iOS** («Aggiungi alla schermata Home»), la persistenza dello storage dopo 7 giorni, le notifiche, le scorciatoie dell'icona su Android: non automatizzabili senza i dispositivi.
- **Rendering di WebKit reale su iPad** (Safari ha differenze di safe-area, tastiera e `100vh` che l'emulazione di Chromium non riproduce); il job `matrix` esegue WebKit di Playwright, che è un'approssimazione, non Safari.
- **Gesti tattili reali** (pressione lunga, trascinamento col dito), vibrazione, rotazione fisica, tastiera a schermo che copre i campi.
- **Prestazioni su hardware vero** (Pixel 9a, iPad Air 4): i tempi con dati grandi misurati in CI sono su un runner condiviso e servono solo a scoprire regressioni grosse.
- **Sync con il server di produzione reale**, latenza di rete mobile, e limiti del piano Supabase.
Collaudo manuale minimo: Pixel 9a (Chrome), iPad Air 4 (Safari, PWA installata), PC Fedora (Chrome, Firefox, Brave) con la checklist di `docs/ACCEPTANCE.md`.

## 9. Ruotare le chiavi
Regola: ruotare **subito** se una chiave è finita in chat, in un log o in git (anche se «solo per un istante»); poi ogni 12 mesi.
| Chiave | Come ruotarla | Effetto |
|---|---|---|
| Chiave **publishable** Supabase (pubblica) | Console → *Project Settings → API Keys*: crea la nuova, aggiorna `VITE_SUPABASE_PUBLISHABLE_KEY` nell'ambiente `production`, ridistribuisci, poi revoca la vecchia | i dispositivi con la build vecchia smettono di sincronizzare finché non si aggiornano; i dati locali restano |
| `service_role` / chiavi segrete | Console → rigenera; non è usata dall'app né dalla CI | nessuno per l'app |
| Password del database | *Database → Settings → Reset database password*; aggiorna `SUPABASE_DB_PASSWORD_PROD` e il gestore | le migrazioni usano la nuova |
| `SUPABASE_ACCESS_TOKEN` | Supabase → Access Tokens: crea il nuovo, sostituisci il secret, revoca il vecchio | nessuno sugli utenti |
| `CLOUDFLARE_API_TOKEN` | Cloudflare → My Profile → API Tokens → *Roll* (o nuovo token con gli stessi permessi, solo Pages Edit); aggiorna il secret | un deploy fallisce se il secret è vecchio |
| Password dell'utente / sessioni | Supabase → Authentication → Users → reimposta; *Sign out all sessions* | i dispositivi devono rifare l'accesso (i dati locali restano) |
| Chiavi dell'utente (AI, intervals.icu) | Si rigenerano nei rispettivi servizi e si reinseriscono in Impostazioni | restano solo sul dispositivo |
| Bind key della bilancia | Si rifà l'abbinamento (guida in app) | solo sul dispositivo |
Dopo una rotazione: ricontrolla la checklist post-release (accesso, sync, deploy) e annota data e motivo in `docs/AGENT_HANDOFF.md` (senza il valore!).

## 10. Protezione di `main` (descritta, NON applicata)
Oggi `main` e il ramo di integrazione ricevono push diretti. Per la 1.0 si consiglia di attivarla, ma **richiede di lavorare con pull request** e per questo cambia il modo di lavorare di tutte le AI: la decide e la applica l'utente (*Settings → Rules → Rulesets → New branch ruleset* su `main`):
- richiedi pull request prima del merge (1 approvazione, anche solo dell'utente);
- richiedi i controlli di stato verdi: `static (lint)`, `static (typecheck)`, `static (unit tests)`, `build`, `e2e (shard 1/4 … 4/4)`, `supabase`;
- blocca force-push e cancellazione del ramo; richiedi la cronologia lineare o i merge commit (non entrambi);
- attiva *Require deployments to succeed before merging* solo se si introduce un ambiente di anteprima;
- *Restrict who can push*: solo l'utente; le AI aprono PR dai rami `ai/**` quando l'utente lo chiede (CLAUDE.md: niente PR non richieste).
Finché non è attiva, vale la regola di CLAUDE.md: `main` si tocca solo con conferma dell'utente. Il lavoro da fare per passare alle PR (workflow `commits` già presente per commitlint, `CODEOWNERS`, template di PR) è in backlog (SNW-2111).

## 11. Monitoraggio minimo
Niente servizi di terze parti che ricevano dati di salute (nessun analytics, nessun tracker di errori che invii il contenuto). Il minimo, a costo zero:
- **Disponibilità**: un controllo esterno gratuito sull'URL di produzione (es. il monitor di Cloudflare/UptimeRobot) con avviso email all'utente; basta una richiesta a `/`.
- **Supabase**: *Reports* (API, Database, Auth) e gli avvisi di utilizzo (§1.6); controllare dopo ogni rilascio e una volta a settimana nelle prime quattro settimane. Segnali: errori 5xx, `rejected-future` frequenti (orologio sbagliato di un dispositivo), crescita di `record_history`, spazio del bucket.
- **Cloudflare Pages**: stato dei deploy e analytics senza cookie (Web Analytics è opzionale: decidere con l'utente; se attivato, deve rispettare la CSP).
- **Nell'app**: l'indicatore «dati al sicuro» (sync, offline, errore) è il monitor che l'utente vede; la pagina Impostazioni → Dati mostra spazio e persistenza; un fallimento di scrittura per spazio esaurito produce `StorageFullError` («Lo spazio del dispositivo è esaurito…»).
- **CI**: il job `matrix` notturno e Lighthouse segnalano regressioni di compatibilità e prestazioni prima dell'utente.
- **Rotazioni e scadenze**: promemoria (nel calendario dell'utente) per rotazione chiavi (12 mesi), rinnovo del dominio, verifica del ripristino (ogni 6 mesi).

## 12. Decisioni dell'utente (24/12/2026)
- **Piano Supabase: Free.** Il piano Free non include backup automatici giornalieri: la protezione dei dati resta l'export/backup dell'app (completo con foto) da fare a mano e prima di ogni migrazione. Si rivaluta il piano Pro quando ci sono dati reali (SNW-2112).
- **Dominio: gratuito di Cloudflare Pages** (`*.pages.dev`), nessun dominio proprio per ora.
- **Approvazione delle PR: delegata alla principale.** Con un solo sviluppatore la protezione di `main` richiede CI verde (static, build, e2e) e nessuna approvazione umana obbligatoria; un'approvazione automatica non sostituisce il collaudo dell'utente, e la pubblicazione in produzione resta con la sua conferma esplicita. Va ancora creata la PR di introduzione (solo se l'utente la chiede).
- **Web Analytics: no.** Nessuna telemetria.
- **Foto: copia sul server e sincronizzazione tra i dispositivi: sì.** Bucket privato `food-photos` con RLS per utente, limite di dimensione, cancellazione in cascata alla cancellazione dell'account; le foto restano comunque nell'export completo (SNW-2113, realizzata: ADR 0009, «Aggiornamento 24/12»).
  - **Spazio:** 500 MB per account e stop a 950 MB per tutto il progetto (piano Free: 1 GB). Una miniatura pesa al massimo 256 KB: almeno 1 900 foto per account. L'app mostra lo spazio in Impostazioni › Dati, avvisa dall'80 % e, a spazio finito, tiene le foto sul dispositivo e riprova da sola. Per cambiare i limiti: nuova migrazione su `photo_storage_totals()`.
  - **Cancellare un account:** (1) *Authentication › Users*: chiudi le sessioni o blocca l'utente, così nessun dispositivo ricarica foto; (2) *Storage › food-photos*: elimina la cartella con l'id dell'utente (dalla console, mai con SQL: SQL toglierebbe la riga e lascerebbe il file); (3) elimina l'utente: record e storico seguono in cascata. Al passo 3 con foto ancora presenti il database risponde con un errore: è voluto.
  - **Da provare sul progetto dev** dopo `migrate-dev`: che la migrazione possa creare il trigger su `auth.users`; che `photo_storage_status()` dia numeri giusti; rifiuto reale di file oltre 256 KB o di altro tipo; due account veri isolati; due dispositivi veri.
