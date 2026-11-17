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
