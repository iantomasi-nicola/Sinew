# SETUP — GitHub, Supabase, Cloudflare, account di prova

Ordine pensato per non creare nulla che poi vada buttato. **Non incollarmi mai password, `service_role`, token o chiavi API**: l'unica cosa che mi puoi dare sono valori *pubblici per progetto* (URL del progetto, `project ref`, chiave "publishable/anon"). Le interfacce delle console cambiano: se un nome di menu non corrisponde, dimmelo e lo adeguo; **i limiti dei piani gratuiti vanno riletti nelle console**, non fidarti dei miei numeri a memoria.

Tempo totale stimato: 40–60 minuti. Tutto a 0 €.

## Stato dello sviluppo locale (aggiornamento 27/10)

La repo corrente è `iantomasi-nicola/Sinew`. Node e pnpm sono preparati nel cloud;
seguire `README.md` per `pnpm install --frozen-lockfile` e `pnpm check`.
I test R1, il dominio e la parte locale di R0 non richiedono account Supabase o
Cloudflare. I passi cloud sotto restano necessari per le rispettive integrazioni e
per il deploy, non sono un blocco a tutto lo sviluppo.
L'accesso Git della sessione Codex è fornito dalla piattaforma: fetch e push del
branch di sviluppo sono stati verificati. Questo non certifica accesso API o CI.
Per leggere Actions serve `api.github.com`, il cui CONNECT era rifiutato dal proxy;
la richiesta di rete è nelle impostazioni dell'ambiente. Ritentare dopo l'applicazione.
La visibilità pubblica/privata e le credenziali cloud non sono state riverificate.

## Passo 0 — Gestore di password
Se non ne hai uno, usane uno (Bitwarden gratuito va bene). Ogni credenziale sotto ci va dentro. Attiva la **2FA** su GitHub, Supabase e Cloudflare.

## Passo 1 — GitHub: repo nuova (A2)
1. **Fatto (27/10):** repo corrente `iantomasi-nicola/Sinew` (origin verificato); `engine2` era il nome provvisorio. Controllare la visibilità nelle impostazioni GitHub. La `.gitignore` riduce gli inserimenti accidentali, ma non impedisce un commit forzato e non sostituisce il controllo dei file.
2. *Settings → Code security*: attiva **Secret scanning** e **Push protection**; attiva **Dependabot alerts**.
3. *Settings → Actions → General*: Actions abilitate; permessi del workflow di default **sola lettura**.
4. **Per una sessione Claude/Sonnet**, se manca l'accesso, autorizzare la sua GitHub App sulla repo: <https://github.com/apps/claude/installations/select_target>. Verificare l'accesso della sessione interessata prima di richiedere nuove autorizzazioni. Codex usa l'autenticazione già fornita dalla piattaforma.
5. **Protezione di `main`** (la attivo io dopo il primo commit, se mi dai accesso admin; altrimenti la fai tu): *Settings → Rules → Rulesets → New branch ruleset* su `main`: richiedi pull request, richiedi i controlli di stato (CI) verdi, blocca force-push e cancellazione, richiedi la risoluzione dei commenti.

## Passo 2 — Supabase: due progetti separati (A1)
**Importante:** sono progetti **nuovi**. Il progetto del vecchio Engine non si tocca e non si usa nei test.
1. Registrati/accedi a Supabase → crea un'*Organization* (piano **Free**).
2. **Progetto `dev`**: *New project* → nome `rebirth-dev` (provvisorio) → **regione UE** (Frankfurt `eu-central-1` o la più vicina UE disponibile) → genera una **password del database** forte e salvala nel gestore (non serve altrove).
3. **Progetto `prod`**: stesso procedimento, nome `rebirth-prod`.
   - Verifica nella console quanti progetti gratuiti consente l'account e cosa succede ai progetti inattivi (storicamente quelli gratuiti vengono **messi in pausa** dopo un periodo senza attività: `dev` può dormire, `prod` lo usi ogni giorno).
4. In **ciascun** progetto, *Authentication → Providers*: lascia **Email** attivo. *Authentication → Settings*: **disattiva le nuove registrazioni** ("Allow new users to sign up" off) — i tuoi utenti li crei tu da *Authentication → Users → Add user / Invite* (uso personale, C4). Mantieni la conferma email.
5. *Project Settings → API*: annota solo **Project URL**, **project ref** e la chiave **publishable (anon)**. **Mai** copiare la `service_role` in nessun posto condiviso.
6. *Project Settings → Access Tokens* (a livello account): crea un **token personale** per la CLI/CI → va solo nei *secret di GitHub* (passo 4), mai in chat.
7. Dimmi: i due *project ref*, gli URL e le chiavi publishable. Le migrazioni e le policy RLS le scrivo io nella repo (`supabase/migrations`) e le applichiamo da CI.

## Passo 3 — Cloudflare Pages (A3, A4)
1. Crea l'account Cloudflare (gratuito) con 2FA.
2. *Workers & Pages → Create → Pages*. Per avere pieno controllo e anteprime per PR consiglio il deploy **da GitHub Actions con Wrangler** (non l'integrazione "connect to git"): il progetto Pages si crea vuoto con il nome scelto (`<nome>.pages.dev` è il sottodominio gratuito che hai scelto, A4). Il nome definitivo lo fissiamo **dopo** la scelta del brand; ora usa un nome provvisorio.
3. *My Profile → API Tokens → Create Token* con permesso **Cloudflare Pages: Edit** limitato all'account; annota anche l'**Account ID**. Vanno nei secret di GitHub (passo 4).
4. Gli header di sicurezza (CSP rigorosa, `Permissions-Policy` per camera/Bluetooth, `Referrer-Policy`, ecc.) li scrivo io in un file `_headers` nella repo.

## Passo 4 — Secret nella repo GitHub
*Settings → Secrets and variables → Actions → New repository secret*:
`SUPABASE_ACCESS_TOKEN`, `SUPABASE_DB_PASSWORD_DEV`, `SUPABASE_DB_PASSWORD_PROD`, `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`. Le due chiavi *publishable* e gli URL non sono segreti: li metto io nella configurazione dell'app.

## Passo 5 — Backup del vecchio Engine (B1: già fatto)
Tienilo **fuori da ogni repo**, in una cartella cifrata o nel gestore. Quando mi servirà per i test di migrazione ne ricavo una **fixture anonimizzata** (nomi, date, valori perturbati) da mettere nella repo; l'originale non entra mai in git né in chat.

## Passo 6 — intervals.icu di test (D3)
Non posso registrare io un account (serve una tua email e un'accettazione dei termini). Procedura:
1. Registra un account intervals.icu con una **seconda email** (es. un alias del tuo indirizzo) e **non collegarlo a Strava, Garmin o altri servizi**.
2. *Settings → Developer Settings*: crea una **API key** e annota l'**Athlete ID** (formato `i12345`). Vanno solo nel gestore di password e, se serve alla CI, nei secret.
3. Dati sintetici: appena la repo esiste genero io file **GPX/TCX/FIT sintetici** (corse, bici, forza) e allenamenti con script di esempio da caricare a mano. Mai dati tuoi veri.

## Passo 7 — PC Fedora (ambiente di sviluppo, opzionale)
Per aprire il progetto anche tu in locale:
- **Node 22 LTS** (via `fnm` o `nvm`), **pnpm** con `corepack enable`, **git**.
- **Supabase CLI** (per le migrazioni locali). La CLI usa i container: su Fedora funziona con **Docker** o con **Podman** (modalità compatibile): **non ho verificato la compatibilità con la tua versione**, la proviamo insieme quando serve.
- Chromium/Chrome e Firefox per i test manuali; i test automatici girano in CI e nella mia sessione.

## Passo 8 — Dispositivi reali (D1, D2)
- **Pixel 9a + Chrome**: unico dispositivo con Web Bluetooth per la S400. Brave su Android: Web Bluetooth può essere disattivato di default (da verificare, non assumerlo).
- **iPad Air 4 + Safari**: niente Web Bluetooth; la PWA va **installata** ("Aggiungi alla schermata Home") per evitare la cancellazione dei dati del sito dopo ~7 giorni di inattività e per le notifiche. Lo testiamo a ogni release.
- **Fedora + Firefox/Chrome/Brave**: Firefox non ha Web Bluetooth né installazione PWA completa su desktop (verifica a ogni release): usato per i test di compatibilità, non come browser primario dell'app.

## Passo 9 — Cosa mi mandi quando hai finito
```
Repo GitHub: <nome>  (Claude App autorizzata: sì/no)
Supabase dev:  ref=<..>  url=<..>  publishable key=<..>  regione=<..>
Supabase prod: ref=<..>  url=<..>  publishable key=<..>  regione=<..>
Cloudflare: account creato (sì/no), progetto Pages provvisorio=<nome>
Secret impostati in GitHub: sì/no (solo l'elenco dei nomi, non i valori)
intervals.icu test: account creato (sì/no)
Backup del vecchio Engine: al sicuro fuori dalla repo (sì/no)
```
