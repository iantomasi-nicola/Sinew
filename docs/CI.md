# CI e pubblicazione in staging (SNW-1113)

Obiettivo: controllo completo in meno di 15 minuti e deploy in staging **solo se tutto è verde**. Prima: un solo lavoro in sequenza (lint, typecheck, test, build, budget, ~600 e2e, Lighthouse, SQL, simulatore) di 30-40 minuti, più un secondo deploy che rifaceva tutto con `pnpm check`.

## Come è fatto (`.github/workflows/ci.yml`)

| Lavoro | Cosa fa | Dipende da |
|---|---|---|
| `static` (3 voci: lint, typecheck, unit tests) | `pnpm lint`, `pnpm typecheck`, `pnpm test` in parallelo | nulla |
| `build` | `pnpm build` + `pnpm --filter @sinew/web budget`; pubblica `apps/web/dist` come artefatto `web-dist` | nulla |
| `e2e` (4 shard) | Playwright `--shard=i/4`; scarica `web-dist`, **non ricostruisce** | `build` |
| `audit` | Lighthouse sulla stessa `web-dist`: 5 esecuzioni, il verdetto è la **mediana** (un punteggio su un runner condiviso oscilla di 0,1 e più tra esecuzioni identiche; `AUDIT_RUNS` la cambia). Soglie invariate: performance 0,85, accessibilità 0,95 | `build` |
| `supabase` | `bash supabase/tests/run.sh` | nulla |
| `simulator` | simulatore di sync, 5000 run | nulla |
| `commits` | commitlint (solo pull request) | nulla |
| `deploy` | richiama `deploy-staging.yml` | `static, build, e2e, audit, supabase, simulator` |

Il percorso critico è `build` (~3 min) → il più lento tra gli shard e2e, non la somma.

- **E2E senza rebuild**: `tools/e2e/playwright.config.ts` avvia `vite preview`, che serve soltanto `apps/web/dist`. Ogni shard scarica l'artefatto in quella cartella. In locale: `pnpm build` una volta, poi i test.
- **Cache**: pnpm (`setup-node cache: pnpm`) e browser Playwright (`~/.cache/ms-playwright`, chiave = versione di Playwright). Se la cache manca resta il vecchio doppio tentativo senza apt, poi con `--with-deps`.
- **Report solo in caso di errore**: in CI il reporter scrive anche l'HTML; se lo shard fallisce si carica l'artefatto `e2e-report-shard-N` (7 giorni).
- **`fail-fast: false`**: se uno shard fallisce gli altri finiscono, così si vedono tutti i difetti in un giro.
- **Timeout** per lavoro (5-25 minuti); il limite unico da 60 minuti non serve più.

## Deploy (`.github/workflows/deploy-staging.yml`)

È un workflow richiamabile (`workflow_call`) usato solo da `ci.yml`, con `needs` su tutti i lavori: se uno è rosso, annullato o saltato, il deploy non parte. Parte solo su push (o avvio manuale della CI) del ramo di integrazione `claude/sinew-engine2-setup-0xhk4t`, mai per pull request né per i rami `ai/**`. Pubblica **lo stesso artefatto** che i test hanno provato (nessuna seconda build), con i segreti Cloudflare già presenti (`CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`), creando il progetto Pages se manca.

Concorrenza: non c'è un `concurrency` a livello di workflow (cancellerebbe anche un deploy già in corso). Ogni lavoro di test ha il suo gruppo `ci-<ref>-<lavoro>` con `cancel-in-progress: true` (un nuovo push sullo stesso ramo annulla i test vecchi); il deploy ha il gruppo `deploy-staging` con `cancel-in-progress: false`: una pubblicazione iniziata finisce, la successiva si accoda.

Produzione: invariata, solo con la conferma esplicita dell'utente.

## Deploy di produzione (`.github/workflows/deploy-production.yml`, SNW-2109)
Solo manuale, con conferma digitata e approvazione dell'ambiente `production`; build separata con i valori Supabase di produzione, controllo del bundle (`scripts/check-prod-bundle.mjs`, test in `apps/web/scripts/`), smoke test sulla build, deploy, tag e Release Report. Procedura, prerequisiti, rollback e cosa non è provato: `docs/PRODUCTION.md` §4b. Il job `supabase` e i test delle funzioni (`pnpm --filter @sinew/edge-functions test`, parte di `pnpm test`) girano in CI come gli altri.

## Matrice dispositivi (`.github/workflows/matrix.yml`, SNW-2101) — **non bloccante**

Un workflow a parte, **non** nel `ci.yml`: il deploy in staging non lo aspetta. Motivo: è lento (3 motori × fino a 6 profili × tutte le rotte principali, più i tempi con due anni di dati) e su Firefox/WebKit richiede le librerie di sistema (`playwright install --with-deps`). Parte **ogni notte alle 02:17 UTC** sul ramo predefinito e **a richiesta** da Actions → Device matrix → *Run workflow* scegliendo il ramo (il ramo di integrazione non è quello predefinito: la notte non lo copre, va lanciato a mano prima di una release). Un lavoro per motore (`chromium`, `firefox`, `webkit`), `fail-fast: false`, report solo in caso di errore (`matrix-report-<motore>`, 7 giorni).

Cosa fa (`tools/e2e/playwright.matrix.config.ts`, test in `tools/e2e/matrix/`):
- **Profili**: telefono 390, Pixel 9a (412×915, 2,625×, touch) in verticale e orizzontale, iPad Air 820 (touch) in verticale e orizzontale, desktop 1440; Firefox 390/820/1440 come finestre semplici (non ha emulazione mobile né touch), WebKit telefono/iPad/desktop. **Non sono nei 4 shard obbligatori** (SNW-4500): restano nella matrice notturna finché non sono stabili su una macchina scarica. Il test «offline» salta WebKit (l'emulazione offline di Playwright rifiuta ogni navigazione, anche quelle servite dal service worker): si prova a mano, `docs/ACCEPTANCE.md` blocco I. Firefox filtra solo l'errore «chunk interrotto da goto» (SNW-4502). In locale servono i browser e, per WebKit, le librerie: `pnpm --filter @sinew/e2e exec playwright install firefox webkit` e `playwright install-deps webkit` (root). Con la macchina carica usare `--workers 2`: i timeout del config sono 60 s. `MATRIX_ENGINES=chromium,firefox,webkit` sceglie i motori (predefinito: solo chromium).
- **Smoke su 9 rotte** (Oggi `/`, Piano `/meals`, Spesa `/shopping`, Dispensa `/pantry`, Check-in `/checkin`, Corpo `/progress`, Allenati `/training`, Impostazioni `/settings`, Bilancia `/settings/scale`): console e pageerror vuoti, nessuno scorrimento laterale, **axe** (contrasto incluso) senza violazioni, bersagli ≥ 44 px.
- **Offline**: dopo il primo caricamento (e una riapertura, perché il service worker controlli la pagina) la rete si stacca e tutte le rotte si aprono senza scorrimento laterale.
- **Safe-area** (solo Chromium, via CDP `Emulation.setSafeAreaInsetsOverride`): la barra in basso sta sopra l'indicatore home (34 px) e l'intestazione sotto la tacca (47 px).
- **Rotazione**: cambiare orientamento sulla Spesa non produce scorrimento laterale.
- **Due anni di dati** (`large-data.spec.ts`, solo Chromium telefono e desktop): 200 alimenti, 100 ricette, 5000 pasti, 700 pesi, 800 attività, 1500 movimenti sintetici ripristinati da «Ripristina»; misura apertura di Oggi, di cinque schermate, ricerca alimenti e il massimo intervallo tra due frame durante lo scorrimento. **Soglie dichiarate** (≈ 5× il valore visto su un portatile, perché un runner condiviso è lento): ripristino 60 s · apertura Oggi 8 s · ogni schermata 6 s (oppure 5× lo stesso schermo vuoto + 1,5 s) · ricerca 2,5 s · intervallo massimo tra frame 400 ms. I tempi si stampano a ogni esecuzione (`[large-data …]`).
- In locale: `pnpm build` poi `E2E_PORT=504x pnpm --filter @sinew/e2e matrix --trace off` (o `-g offline` per un solo test).

**Verificato in locale** (24/12/2026, macchina condivisa con carico 40+ su pochi core: i tempi sono pessimistici): Chromium, tutti i 6 profili, 62 test verdi + 6 offline + 2 di dati grandi. **Firefox e WebKit non si sono potuti eseguire qui**: `playwright install` fallisce perché mancano le librerie di sistema (serve `apt`/`--with-deps`, vietato). Le loro configurazioni sono scritte ma **mai eseguite**: il primo giro vero sarà quello notturno; ci si aspettano differenze (safe-area e `isMobile` in WebKit) da sistemare allora. Ciò che la matrice non può provare (Web Bluetooth, fotocamera reale, installazione PWA su iOS, Safari vero): `docs/PRODUCTION.md` §8.

## Test di caos dei dati (`packages/data/src/chaos.test.ts`, SNW-2102)
Girano con i test normali del pacchetto (`pnpm test`): ricarica durante una scrittura (batch tutto-o-niente, archivio e outbox sempre allineati), quota di storage esaurita (`StorageFullError`, nulla di salvato a metà, si riscrive appena c'è spazio, anche in un ripristino), database aperto da una scheda con versione più recente (rifiuto `newer-than-code`, dati intatti), due schede che scrivono insieme (nessuna scrittura persa, stessa chiave risolta per timbro), backup troncato in qualsiasi punto / con un carattere alterato / di versione futura (mai un'eccezione, archivio invariato, quarantena con motivo), orologio spostato indietro o molto avanti (il timbro non regredisce, un timbro a più di 24 h dal futuro non entra).

## Rilanciare un solo shard

- Da GitHub: Actions → la run → «Re-run failed jobs» (o il menu del singolo lavoro `e2e (shard 3/4)` → Re-run). L'artefatto `web-dist` della run resta disponibile per 3 giorni.
- In locale, stesso shard e stessa build:
  ```bash
  pnpm build
  E2E_PORT=5531 pnpm --filter @sinew/e2e exec playwright test --shard=3/4 --trace off
  ```
  Un singolo file o titolo: `... playwright test smoke.spec.ts -g "Search button"`.
- Elenco dei test di uno shard senza eseguirli: `playwright test --list --shard=3/4`.

## Verificato in locale

- `--list --shard=1..4/4`: 154 + 154 + 154 + 153 = 615 test, nessun duplicato, unione identica all'elenco completo.
- Shard 1/4 eseguito davvero (4 core, 2 worker): 144 passati, 10 saltati, 5,1 minuti. Stima del percorso critico su GitHub: build ~3 min + preparazione ~1 min + shard più lento ~5-7 min = circa 10-12 minuti (non misurato su un runner).
- YAML validato con `@action-validator/cli`.

## Non provato (serve una run reale su GitHub)

Tempi veri sui runner, riuso dell'artefatto da parte di `workflow_call`, cache dei browser alla seconda run, comportamento delle `concurrency` per lavoro in caso di push ravvicinati, e il deploy vero con i segreti. Alla prima run sul ramo di integrazione controllare la durata totale e che `deploy` compaia come richiamo del workflow.

## Come scrivere un e2e stabile (SNW-1800)

Regole emerse dalla caccia ai test instabili (design-audit-oggi-cibo, QuantityField, capture, calendar-actions, pantry-shopping, design-audit-corpo, smoke). Ogni regola ha la causa vista.

1. **Attese su stato osservabile, mai su tempo.** `expect(locator)...` (si riprova da solo) o `expect.poll`; niente `waitForTimeout` per «aspettare che sia pronto». Il `waitForTimeout(300)` che resta negli audit serve solo a lasciar finire il layout prima di misurare, non a sincronizzare.
2. **Niente `force: true` su radio/checkbox.** I segmenti e le strisce dei giorni hanno il radio nativo trasparente che copre il segmento: un clic normale funziona. `force` salta il controllo «stabile» e il clic cadeva su uno sheet ancora in animazione (pantry-shopping:206 falliva «Clicking the checkbox did not change its state»). Se serve forzare, è un difetto dell'app da correggere.
3. **I limiti predefiniti sono per un portatile libero.** Un test con più passaggi axe dura 8 s in locale e 28 s con CPU dimezzata (runner condiviso). `playwright.config.ts` ha `timeout: 60_000` e `expect.timeout: 10_000`; una attesa che non arriverà mai fallisce comunque, solo più tardi. Un'attesa di calcolo lungo (decodifica del codice a barre, camera) dichiara il proprio `timeout` accanto all'asserzione.
4. **Prova sotto carico, non solo a vuoto.** `E2E_CPU=2` (o 3) rallenta la CPU del browser (throttling DevTools), `--repeat-each=10` e `--workers=4` aggiungono concorrenza. Un test deve passare a `E2E_CPU=2`; a 3 con 4 worker anche i più pesanti vanno al limite e non è un difetto del singolo test.
5. **Niente stato di modulo condiviso fra test.** Un array `problems` a livello di file passava da un test all'altro nello stesso worker: il secondo ereditava i difetti del primo. Si azzera in `test.beforeEach`.
6. **Niente dipendenza dalla data di oggi.** Tutti i helper (`dayAt`, `weekDay`, `nowMs`, `weekdayIndex`) leggono `support/clock.ts`; non usare `new Date()` / `Date.now()` nei test. `E2E_TODAY=2026-11-29` esegue tutta la suite come se oggi fosse quel giorno (anche l'orologio del browser, con `support/test.ts`): provare almeno un lunedì, una domenica, un giovedì (il giorno +3 cade nella settimana dopo), fine mese/anno e il 29 febbraio. Importare `test` da `./support/test`, non da `@playwright/test`.
7. **Le misure di layout non dipendono da un font installato.** Georgia manca su certi runner: si provano anche le famiglie generiche (`serif`, `monospace`, `sans-serif`), che esistono sempre e si misurano diverse.
8. **Input lunghi si incollano, non si digitano.** `userEvent.type` con 400 cifre sono 400 render (1,2 s a vuoto, oltre il limite sotto carico): `userEvent.paste`.
9. **Le sorgenti d'ingresso finte sono locali.** Rete, camera e bilancia sono risposte da Playwright; niente host reali (vedi `support/fake-*.ts`).
