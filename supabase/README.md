# supabase — parte server della sincronizzazione (R4)

Implementazione SQL del protocollo di `docs/adr/0002-sync.md`. Il modello eseguibile di riferimento è il simulatore `spikes/r1-sync` (`src/server.ts`): queste funzioni ne riproducono la semantica su Postgres.

Qui **non** c'è niente che si colleghi ai progetti Supabase reali: le migrazioni le applica il workflow `.github/workflows/migrate-dev.yml` **solo su DEV** al push; la produzione solo con la conferma esplicita dell'utente.

## Struttura
| Percorso | Cosa |
|---|---|
| `migrations/20261027120000_records.sql` | tabelle `records` e `record_history`, sequenza `records_server_seq`, RLS, permessi, funzioni `push_records`, `pull_records`, `purge_record_history` |
| `migrations/20261104120000_food_photos_storage.sql` | bucket privato `food-photos` (256 KB, WebP/JPEG) e quattro politiche RLS su `storage.objects` per `authenticated` (ADR 0009) |
| `migrations/20261224100000_records_hardening.sql` | cancellazione a cascata con l'account, limite di 4 MiB per record e nomi di collection stretti in `push_records`, retention dello storico applicata a ogni push |
| `migrations/20261224120000_photo_storage_quota.sql` | quota delle foto (500 MB per account, 950 MB per progetto) nella politica di inserimento, `photo_storage_status()` per il client, rifiuto di cancellare un account che ha ancora foto |
| `migrations/20261225100000_sync_quota.sql` | `sync_limits` (200 000 record e 120 invii/minuto per account), `push_rate`, controlli in `push_records` (`PT413` `quota-rows`, `PT429` `rate-limited`) |
| `migrations/20261225110000_purge_schedule.sql` | job pg_cron giornaliero `sinew-purge-record-history` (nessun effetto senza pg_cron) |
| `tests/run.sh` | avvia un Postgres 16 temporaneo, applica stub e migrazioni, esegue i test, spegne e cancella |
| `tests/support/supabase_stub.sql` | **solo test**: schema `storage` minimo (`buckets`, `objects` con RLS attiva, `foldername`), ruoli `anon`/`authenticated`/`service_role`, `auth.uid()` finto (legge `request.jwt.claim.sub`), permessi predefiniti larghi come su Supabase |
| `tests/support/helpers.sql` | **solo test**: asserzioni in SQL semplice (`RAISE EXCEPTION`); pgTAP non è installato |
| `tests/10_push.sql` … `40_retention.sql`, `50_storage.sql`, `60_hardening.sql` | test, ognuno in un database copiato dal modello pulito |
| `tests/concurrency/` | due sessioni psql in parallelo che fanno push per lo stesso utente, una terza che fa pull per cursore nel frattempo |

## Come lanciare i test
```
bash supabase/tests/run.sh
```
Requisiti: binari di PostgreSQL 16 in `/usr/lib/postgresql/16/bin` (altrimenti `PG_BIN=...`). Il server ascolta **solo** su un socket Unix nella cartella temporanea (porta logica `PG_TEST_PORT`, predefinita 54329), nessuna rete. Da root il server gira come utente `postgres` (initdb rifiuta root). `CONCURRENCY_PUSHES` (predefinito 300) regola la durata della prova di concorrenza. Durata tipica: ~4 s.

Il database di prova usa una collation ICU che **ignora la punteggiatura** (`en-US-u-ka-shifted`), come la collation `en_US` predefinita di Supabase: così i test dimostrano che il confronto degli HLC non dipende dalla collation del database.

## Contratto delle funzioni (chiamate RPC di PostgREST)

### `push_records(batch jsonb) → jsonb`
- Ingresso: array JSON di **al massimo 500** righe `{"collection", "id", "hlc", "deleted", "data"}`.
  - `collection`: `^[a-z][a-z0-9_]{0,63}$`, la stessa regola del client;
  - `id`: UUID;
  - `hlc`: `wall(15):counter(6):node`, con `wall` in millisecondi epoch e `node` in `[0-9a-z-]{1,64}` (come `encodeHlc`);
  - `deleted`: booleano; `data` obbligatorio e non nullo se `deleted` è falso, nullo se è vero; al massimo 4 MiB come testo (il client si ferma a 1 MiB di caratteri, quindi non ci arriva mai).
  - Ogni altra chiave (anche `user_id`) è **ignorata**: il proprietario è sempre `auth.uid()`.
- Un batch malformato fallisce **per intero** con SQLSTATE `22023` e non scrive nulla. Senza utente: `42501`.
- Uscita: `{"results": [...], "serverTime": <ms epoch>}`, un risultato per riga e nello stesso ordine: `{"collection", "id", "hlc", "status"}` con `status` = `applied` | `duplicate` | `superseded` | `rejected-future`. `superseded` porta anche `winner` = `{"collection", "id", "hlc", "deleted", "data"}`.
- Limite di 500 righe: con record da ~1 KB il corpo resta sotto ~0,5 MB e il lock per utente dura poco; il client spezza l'outbox in più chiamate.

### `pull_records(cursor bigint, lim int) → jsonb`
- Righe dell'utente con `server_seq > cursor`, in ordine di `server_seq`, al massimo `lim` (1–1000).
- Uscita: `{"rows": [{"collection", "id", "hlc", "deleted", "data", "serverSeq"}], "nextCursor", "hasMore", "serverTime"}`. Con pagina vuota `nextCursor` = `cursor`.
- Gira con i diritti del chiamante (`security invoker`): RLS si somma al filtro esplicito su `auth.uid()`.

I nomi in camelCase seguono `spikes/r1-sync/src/protocol.ts` (`PushResponse`, `PullResponse`).

### `purge_record_history(older_than interval default '30 days') → bigint`
Cancella lo storico più vecchio della retention e restituisce quante righe. Eseguibile solo da `service_role` (e dal proprietario), non dai client.

## Permessi
- RLS attiva su `records` e `record_history`; politica di sola lettura `user_id = auth.uid()` per `authenticated`.
- Revocati **tutti** i privilegi su tabelle e sequenza a `public`, `anon`, `authenticated`, `service_role`; a `authenticated` resta solo `SELECT` (filtrato da RLS). Ogni scrittura passa da `push_records` (`security definer`, `search_path = ''`).
- `anon` non può né leggere né chiamare le funzioni.

## Foto dei prodotti: bucket `food-photos` (ADR 0009)
Contratto per il client (non c'è nessuna funzione SQL: si usa l'API Storage con la sessione dell'utente).
- Oggetto: `food-photos/<auth.uid()>/<Food.photo.path>` (es. `<uid>/<foodId>.webp`). Il primo segmento **deve** essere l'uid della sessione; la radice del bucket e le cartelle altrui sono chiuse.
- Bucket privato: nessun URL pubblico; si leggono con URL firmati a breve scadenza.
- Politiche `food_photos_{select,insert,update,delete}_own` solo per `authenticated`: `bucket_id = 'food-photos'` e `(storage.foldername(name))[1] = auth.uid()::text`. `anon` non ha politiche. Il listing è una SELECT: mostra solo la cartella propria.

| Garanzia | Chi |
|---|---|
| Isolamento tra utenti, `anon` escluso, solo questo bucket | **RLS** (testato in `50_storage.sql`: due utenti, anon, nessun uid, spostamenti, maiuscole, uid non al primo segmento, riapplicazione idempotente) |
| Privato, 262 144 byte, `image/webp` e `image/jpeg` | **bucket**, imposto dal **servizio Storage** all'upload, non da RLS: i test controllano solo la riga del bucket; il rifiuto reale va provato su dev |
| Contenuto davvero WebP/JPEG, `bytes` coerente | client e dominio |

Nota sui test: UPDATE e DELETE con `WHERE` richiedono anche la visibilità della riga, quindi la politica di select protegge in profondità anche update/delete (e lo spostamento di un oggetto): allentare una sola di quelle politiche non basta a far cadere il test, mentre rimuovere o allentare select/insert sì, e rimuovere qualsiasi politica fa fallire il conteggio e la prova «A scrive/cancella il proprio».

## Mappa con gli invarianti del simulatore
| Invariante (`spikes/r1-sync/src/invariants.ts`) | Dove si garantisce in SQL | Test |
|---|---|---|
| L — liveness | lato client (outbox, ri-stampe) | — (resta al pacchetto di sync) |
| P1 — convergenza | `pg_advisory_xact_lock` per utente **prima** di `nextval`: i commit di un utente seguono l'ordine di `server_seq`, quindi il pull per cursore vede sempre un prefisso esatto | `concurrency/` (puller solo per cursore, confronto finale con `records`) |
| P2 — LWW per HLC | upsert condizionato `r_hlc > cur.hlc` con collation `"C"` (ordine dei byte = ordine di `encodeHlc`) | `10_push` (permutazioni, nodi `a-c`/`ab`), `concurrency/check.sql` |
| P2b — nessun intento perso | il server restituisce l'HLC di ogni riga e `duplicate` è idempotente: il client toglie dall'outbox solo la voce con lo **stesso** HLC | `10_push` (batch ripetuto); l'ack resta lato client |
| P3 — audit dei perdenti | `record_history`: `superseded` (perdente in arrivo) e `replaced` (vincente precedente sostituito) | `10_push`, `concurrency/check.sql`, `40_retention` |
| P4 — ordine di sessione | lato client (HLC monotono); il server elabora il batch nell'ordine ricevuto | `10_push` (stessa chiave due volte nello stesso batch) |
| P5 — orologi limitati | `rejected-future` se `wall > serverTime + 60 000 ms`, con `serverTime` letto **dopo** il lock | `10_push` (120 s rifiutato, 50 s accettato) |
| Isolamento tra utenti (non modellato dal simulatore) | RLS + `auth.uid()` come unico proprietario | `20_rls` (due utenti, `user_id` falsificato, scritture dirette negate) |

## Differenze tra simulatore e Postgres (emerse implementando)
- **Il lock serve due volte.** Il simulatore fa vedere a `decide` anche le scritture non ancora committate (`latest`, come un lock di riga). In Postgres una `SELECT` normale non le vede: senza advisory lock due push concorrenti sulla stessa chiave leggono entrambe la versione vecchia e l'`ON CONFLICT DO UPDATE` sovrascrive anche con un HLC **minore**, perdendo la voce di storico. Togliendo il lock la prova di concorrenza fallisce sia su P1 (57–95 righe mai viste dal cursore, 5 esecuzioni su 5) sia su P3 (585 versioni tracciate su 600).
- **Visibilità e lock:** Postgres rende visibile il commit prima di rilasciare i lock della transazione, quindi chi aspetta il lock assegna le proprie sequenze solo quando le precedenti sono già leggibili. Le sequenze non sono transazionali: un rollback lascia buchi in `server_seq`, che per il cursore sono innocui.
- **`now()` è l'inizio della transazione**: dopo l'attesa del lock sarebbe vecchio. `serverTime` e il controllo `rejected-future` usano `clock_timestamp()` letto una volta dopo il lock.
- **Collation:** la collation predefinita di Supabase ordina gli HLC diversamente dai byte (ignora `-`). Le colonne `hlc` sono `collate "C"`; senza, il test `a-c`/`ab` fallisce.
- **Batch malformato:** il simulatore non lo prevede; qui è un errore dell'intera chiamata (`22023`), non uno stato per riga. Il client valida con Zod prima dell'invio.
- **HLC uguale con dati diversi** è trattato come `duplicate` (come nel simulatore): non si può verificare senza confrontare i dati e, per costruzione dell'HLC, non succede tra client corretti.
- **pgTAP:** l'ADR lo cita, ma non è installato in questo ambiente: i test usano SQL semplice con `RAISE EXCEPTION`. Si possono convertire a pgTAP quando la CI userà `supabase test db`.

## Limiti noti (da portare nel backlog)
- **Pulizia dei tombstone** e regola di «resync completo» per cursori più vecchi dell'orizzonte: non implementate (i tombstone restano per sempre).
- **Retention dello storico:** ogni push cancella lo storico scaduto (30 giorni) di chi scrive; per chi non scrive più lo fa il job pg_cron giornaliero (migrazione `20261225110000`; da verificare dal vivo, SNW-5802).
- **Quota per utente:** 200 000 record e 120 invii al minuto per account (`sync_limits`), 500 MB di foto; da confermare con PostgREST vero (SNW-5800).
- **Foto di un account cancellato:** gli oggetti Storage non seguono la cascata: li rimuove la funzione Edge `delete-account` con l'API Storage prima di eliminare l'utente (da provare dal vivo, SNW-5801).
- **Stub di Supabase:** `auth.uid()`, ruoli e privilegi predefiniti sono imitati; il comportamento su un progetto vero (proprietario `postgres` non superutente, PostgREST, Realtime) va confermato quando la CI applicherà le migrazioni al progetto dev.
- **Chiave del lock:** `hashtextextended('sinew.records:' || uid)`; una collisione tra due utenti li serializzerebbe soltanto (nessun effetto sulla correttezza).
- **Scritture amministrative:** anche `service_role` non può scrivere `records` direttamente; correzioni di dati e migrazioni passano da `push_records` (ADR 0002).
- **Stub di Storage:** `storage.buckets`/`storage.objects`/`foldername` imitano solo le colonne e la funzione usate; il servizio reale (limite di dimensione, MIME, nomi unici per bucket) e il ruolo proprietario delle tabelle vanno confermati sul progetto dev dopo il workflow `migrate-dev` (SNW-542).
