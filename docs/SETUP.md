# SETUP — GitHub, Supabase, Cloudflare, account di prova

Ordine pensato per non creare nulla che poi vada buttato. **Non incollarmi mai password, `service_role`, token o chiavi API**: l'unica cosa che mi puoi dare sono valori *pubblici per progetto* (URL del progetto, `project ref`, chiave "publishable/anon"). Le interfacce delle console cambiano: se un nome di menu non corrisponde, dimmelo e lo adeguo; **i limiti dei piani gratuiti vanno riletti nelle console**, non fidarti dei miei numeri a memoria.

Tempo totale stimato: 40–60 minuti. Tutto a 0 €.

## Passo 0 — Gestore di password
Se non ne hai uno, usane uno (Bitwarden gratuito va bene). Ogni credenziale sotto ci va dentro. Attiva la **2FA** su GitHub, Supabase e Cloudflare.

## Passo 1 — GitHub: repo nuova (A2)
1. **Fatto (27/10):** repo creata come `engine2` e poi rinominata dall'utente in `iantomasi-nicola/Sinew` (privata; il vecchio indirizzo `engine2` reindirizza). La `.gitignore` impedisce di committare backup e segreti.
2. *Settings → Code security*: attiva **Secret scanning** e **Push protection**; attiva **Dependabot alerts**.
3. *Settings → Actions → General*: Actions abilitate; permessi del workflow di default **sola lettura**.
4. **Autorizza la GitHub App di Claude anche su questa repo**: <https://github.com/apps/claude/installations/select_target> → il tuo account → *Configure* → aggiungi la repo. Senza questo non posso fare push (la sessione attuale vede solo `iantomasi-nicola/engine`). Poi dimmi il nome della repo e la collego io.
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
2. **Il progetto Pages non lo crei tu**: lo crea la CI con Wrangler (`wrangler pages project create`) al primo deploy, così le anteprime per PR sono già configurate (deploy da GitHub Actions, non l'integrazione "connect to git"). Il sottodominio gratuito sarà `<nome>.pages.dev`.
3. *My Profile → API Tokens → Create Token → Create Custom Token*: nome `sinew-ci`; permesso **Account → Cloudflare Pages → Edit**; *Account Resources → Include →* il tuo account. Annota anche l'**Account ID** (home del dashboard, colonna destra). Token e Account ID vanno **solo** nei secret di GitHub (passo 4) e nel gestore di password.
4. Gli header di sicurezza (CSP rigorosa, `Permissions-Policy` per camera/Bluetooth, `Referrer-Policy`, ecc.) li scrivo io in un file `_headers` nella repo.

## Passo 4 — Secret nella repo GitHub
*Settings → Secrets and variables → Actions → New repository secret*:
| Nome | Dove si prende |
|---|---|
| `SUPABASE_ACCESS_TOKEN` | supabase.com → avatar → *Account → Access Tokens → Generate new token* |
| `SUPABASE_DB_PASSWORD_DEV` | password del database del progetto dev (persa? *Project Settings → Database → Reset database password*) |
| `SUPABASE_DB_PASSWORD_PROD` | idem per prod |
| `CLOUDFLARE_API_TOKEN` | token del passo 3 |
| `CLOUDFLARE_ACCOUNT_ID` | Account ID del passo 3 |

Le due chiavi *publishable* e gli URL non sono segreti: li metto io nella configurazione dell'app.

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
- **Scorciatoie dell'icona** (Check-in · Scansiona un alimento · Piano pasti · Lista della spesa): dopo l'installazione, sul **Pixel** si tiene premuta l'icona di Sinew nella schermata Home o nel cassetto e compaiono le quattro voci; su **Chrome/Brave desktop** si fa clic destro sull'icona dell'app installata (barra delle applicazioni o dock). Sull'**iPad (Safari)** le scorciatoie del manifest non sono supportate: l'icona si apre sempre su «Oggi». Dopo un aggiornamento dell'app Android può rileggere le scorciatoie solo alla reinstallazione o dopo un po': se mancano, disinstalla e reinstalla la PWA. La lista sta in `apps/web/src/pwa/shortcuts.ts` (una sola fonte, con test).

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
