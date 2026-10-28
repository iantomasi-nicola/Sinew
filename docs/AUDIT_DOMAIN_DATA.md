# Audit indipendente — `packages/domain` e `packages/data`

- **Data:** 28/10/2026 · **Commit esaminato:** `060095f` (ramo `agent/audit-night`, sola lettura)
- **Perimetro:** `packages/domain`, `packages/data` e i loro punti di contatto con `packages/sync`, `apps/web` e `supabase/` (solo lettura).
- **Metodo:** lettura del codice e riproduzione di ogni difetto con test vitest temporanei **fuori dalla repo** (cartella scratch, alias `@sinew/*` verso i sorgenti della worktree), più un Postgres 16 usa e getta con migrazioni e stub di `supabase/tests` per il lato server. Nessun file di codice modificato.
- **Regola seguita:** qui sotto c'è solo ciò che è stato riprodotto. Le ipotesi stanno in «Sospetti non verificati».

## Riepilogo per gravità

| # | Gravità | Area | Difetto |
|---|---|---|---|
| A1 | **Alto** | data · sync | Un record con JSON annidato oltre ~1.000–2.000 livelli fa lanciare `RangeError` a `validateRecord`, `ingestRemote`, `importBackup`/`restoreBackup`: niente quarantena, pull bloccato per sempre, stato «syncing» infinito. Il server accetta e restituisce quel record. |
| M1 | Medio | domain · money | `scaleMoney`/`costOf`: l'arrotondamento half-up perde un centesimo sui mezzi centesimi per errore in virgola mobile. |
| M2 | Medio | domain · nutrition | `sumNutrients`: la copertura delle kcal vale 1 anche quando delle voci hanno energia ignota (ignoto trattato come completo). |
| M3 | Medio | apps/web ↔ data | Due modi diversi di scegliere il «prezzo corrente» danno risposte diverse, e FoodEditor e Spesa creano due record prezzo per lo stesso alimento. |
| M4 | Medio | data · record | Lo store accetta record con `data.id` diverso dalla chiave `id`; l'app legge per `data.id`, così compaiono duplicati e una modifica può sovrascrivere il record sbagliato. |
| M5 | Medio | domain · ledger | `stockLevel` dipende dall'ordine dei movimenti dello stesso giorno: un acquisto e un consumo del giorno danno 500 g oppure 400 g. |
| B1 | Basso | domain · projection | `projectFood` segnala un ammanco fantasma (`toBuy` 5,5·10⁻¹⁷) per un errore in virgola mobile. |
| B2 | Basso | domain · quantitytext | `formatQuantityText` scrive «1,125 kg», che `parseQuantityText` poi rifiuta (`ambiguous-number`); il test di proprietà esclude proprio quel caso. |
| B3 | Basso | data · sync | `LocalStore.restamp` è implementato e testato ma nessuno lo usa; sync lo reimplementa con `replaceAll` (codice morto più logica parallela). |
| B4 | Basso | domain | `isMonday` è scritto tre volte (mealplan, trainingplan, activities). |
| B5 | Basso | data → apps/web | I messaggi inglesi di `OffError.message` (`@sinew/data`) arrivano tali e quali all'interfaccia, senza i18n. |
| B6 | Basso | domain · quantitytext | Nessun limite superiore: «999999999999999999999999 g» diventa una quantità valida (1e24 g). |

Aree verificate **senza difetti** sono in fondo al documento.

---

## A1 — Alto: JSON molto annidato blocca validazione, pull e backup

**Dove:** `packages/data/src/record.ts:24-36` e `:56-68` (`z.json()` ricorsivo dentro `RecordSchema`), con le stesse conseguenze in `ingest.ts:34-50`, `backup.ts:96-119` e `json.ts:9-18` (`canonicalJson` ricorsivo). In `packages/sync/src/engine.ts:228-246` (`pullAll`) l'eccezione non è intercettata.

**Cosa succede:** `RecordSchema.safeParse` non restituisce un errore: lancia `RangeError: Maximum call stack size exceeded`, perché la ricorsione di Zod su `z.json()` esaurisce lo stack. Di conseguenza:
- `ingestRemote` lancia prima di mettere la riga in quarantena e prima di far avanzare il cursore. Ogni pull successivo riscarica la stessa pagina e fallisce di nuovo: la sincronizzazione **resta bloccata per sempre** su tutti i dispositivi dell'utente;
- `SyncEngine.run()` lancia dentro `cycle()` e non chiama mai `emit`: lo stato resta `syncing`, e la promessa rifiutata finisce in `void syncNow()` (`apps/web/src/sync/service.ts:83,97`) senza che nessuno la gestisca;
- `importBackup`/`restoreBackup` lanciano, il file non va in quarantena e la regola «se invalido va in quarantena, mai pagina bianca» non è rispettata.

**Il server lo accetta:** su Postgres 16 locale, con `supabase/tests/support/supabase_stub.sql`, la migrazione e `helpers.sql`, `push_records` di un record annidato a 3.000 livelli risponde `applied`, e `pull_records(0, 10)` lo restituisce (21.229 caratteri). Basta quindi un client difettoso o una sessione dell'utente compromessa per bloccare tutti i dispositivi.

**Riproduzione (vitest, Node 22):**
```ts
import { validateRecord, ingestRemote } from "@sinew/data";
let v: unknown = 1; for (let i = 0; i < 2000; i++) v = { a: v };
const row = { collection: "notes", id: "00000000-0000-4000-8000-0000000000aa", data: v, hlc: "001800000000000:000000:dev-b", deleted: false };
validateRecord(row);          // lancia RangeError (1.000 livelli: ok; 2.000: lancia)
await ingestRemote(ctx, [row], 1); // lancia: niente quarantena, il cursore non avanza
```
Lato server (psql sul database di test):
```sql
select public.push_records(jsonb_build_array(jsonb_build_object('collection','notes','id','a0000000-0000-4000-8000-0000000000dd',
  'hlc',test_support.hlc(1000,0,'phone'),'deleted',false,'data',(repeat('{"a":',3000)||'1'||repeat('}',3000))::jsonb)));
-- status: applied
```

**Correzione suggerita:**
1. Un controllo **iterativo** di profondità e dimensione (per esempio al massimo 64 livelli e 1 MB) prima di `RecordSchema`, dentro `validateRecord`: oltre il limite il risultato è `err(...)`, cioè quarantena, non un'eccezione.
2. Per difesa in profondità, `ingestRemote` e `readBackup` intercettano qualunque eccezione di validazione riga per riga e la trasformano in una voce di quarantena.
3. Lato server, lo stesso limite in `push_records`, con un ADR della principale (`supabase/` è riservato).

Test da scrivere per primi: «una riga annidata a 5.000 livelli va in quarantena e il cursore avanza».

---

## M1 — Medio: half-up sbagliato di un centesimo

**Dove:** `packages/domain/src/money.ts:30-33` (`roundHalfUp`), `:44-48` (`scaleMoney`), `:102-108` (`costOf`).

**Cosa succede:** il prodotto `minor * factor` in virgola mobile cade appena sotto il mezzo (per esempio `100 * 0.285 = 28.499999999999996`), così `roundHalfUp` arrotonda per difetto.

**Riproduzione:**
```ts
scaleMoney(createMoney(100,"EUR"), 0.285)            // 28, atteso 29 (esatto 28,5)
// costOf: prezzo 0,25 € per 100 g, quantità 58 g
costOf(createPrice(money(25), qty(100,"g"), "user", d, true), qty(58,"g")) // 14, atteso 15 (esatto 14,5)
```
Una ricerca su prezzi da 1 a 500 centesimi e quantità da 1 a 1.000 g trova subito altri casi: 0,15 €/100 g × 410 g dà 61 invece di 62; 0,25 €/kg × 580 g dà 14 invece di 15; 0,25 €/100 g × 114, 226, 230, 402 e 406 g sbagliano tutti di un centesimo.

**Correzione suggerita:** calcolare in razionali interi. `costOf` conosce numeratore e denominatore: quantità nell'unità di riferimento come intero (o con scala decimale) e `minor * num`, poi una divisione intera con resto e half-up sul resto (`2*r >= den`). In alternativa, `scaleMoney(money, num, den)` con interi sicuri. Test a doppia via: confronto con la frazione esatta (come nella riproduzione).

---

## M2 — Medio: copertura delle kcal = 100% con energia ignota

**Dove:** `packages/domain/src/nutrition.ts:35-50` (`sumNutrients`). L'effetto arriva a `dayTotals`/`weekTotals` (mealplan), `recipeNutrients` e `dietReport` (`reliable`).

**Cosa succede:** la copertura è pesata sull'energia, e l'energia di una voce con `kcal: null` vale 0 (`p.kcal ?? 0`). Per la chiave `kcal`, quindi, le voci senza energia non pesano né sul numeratore né sul denominatore: `coverage = 1`. Il totale delle kcal risulta «affidabile» anche quando metà degli alimenti non ha energia. Questo contraddice `null ≠ 0` e la promessa del tipo («a lower bound when coverage is below 1»).

**Riproduzione:**
```ts
const t = sumNutrients([{ ...unknownNutrients(), kcal: 100, protein: 10 }, { ...unknownNutrients(), kcal: null, protein: 30 }]);
t.kcal // { total: 100, coverage: 1 }  ← la seconda voce non ha energia
```
Le voci con kcal ignote pesano zero anche nella copertura degli altri nutrienti (proteine 30 g contate, peso 0).

**Correzione suggerita:** quando una voce ha `kcal === null`, la copertura dell'energia non può essere 1. Per esempio, una copertura «per voce» (`known / parts.length`) per la chiave `kcal`, oppure il minimo tra copertura per energia e copertura per voce. È una scelta di metodo da registrare (ADR o `SCIENTIFIC_METHODS.md` a cura della principale). Il test esistente «coverage è tra 0 e 1» non intercetta il caso.

---

## M3 — Medio: due «prezzi correnti» diversi per lo stesso alimento

**Dove:**
- `apps/web/src/features/foods/lib/records.ts:46-55` (`readPrices`): sceglie l'**ultimo record nell'ordine di lista**, cioè per UUID;
- `apps/web/src/features/pantry/kitchen.ts:202-210` (`currentPrices`): sceglie per `asOf` più recente, poi per id;
- `apps/web/src/features/foods/FoodEditor.tsx:103`: `existingPrice?.id ?? ctx.newId()` (id **casuale**), mentre `apps/web/src/features/shopping/actions.ts:107` usa `priceIdFor(food.id)` (id **deterministico**).

**Cosa succede:** se un alimento ha un prezzo creato nell'editor e poi il prezzo viene cambiato dalla Spesa, esistono due record `food_prices` per lo stesso `foodId`. Spesa e Dispensa mostrano il prezzo nuovo. L'editor dell'alimento ha circa una probabilità su due, a seconda dell'ordine degli UUID, di mostrare e poi riscrivere il prezzo vecchio. È logica duplicata con risultati diversi (regola 8).

**Riproduzione:**
```ts
// due record food_prices per lo stesso foodId: id "ffff…" a 1,00 € del 01/10, id "0000…" a 2,00 € del 20/10
readPrices({ status: "ready", records }).get(foodId)   // 100, 2026-10-01
currentPrices(records.map(foodPriceFromData)).get(foodId) // 200, 2026-10-20
```

**Correzione suggerita:** un solo selettore in `@sinew/domain` (per esempio `currentPrice(prices, foodId)`, il più recente per `asOf` e poi per stamp) usato da entrambe le schermate, e un solo id per prezzo (`priceIdFor(foodId)` anche nell'editor). In più, una migrazione che fonda i duplicati esistenti.

---

## M4 — Medio: chiave del record e `data.id` possono divergere

**Dove:** `packages/data/src/record.ts:56-68` (`validateRecord`) e `packages/data/src/domain-records.ts:307-321` (`viaFactory`): lo schema di collezione valida solo `data` e non confronta `data.id` con `record.id`. In app, `apps/web/src/features/foods/lib/records.ts:30-41` indicizza per `made.value.id` (l'id dentro `data`).

**Cosa succede:** un record `foods` con chiave `aaaa…` e `data.id = bbbb…` è valido. Se arriva da backup, dal server o da un altro client:
- l'elenco mostra due alimenti con lo stesso id;
- salvando, `putRecord({collection:"foods", id: food.id})` scrive sulla chiave `bbbb…`, cioè sovrascrive un altro record o ne crea uno nuovo, e il record `aaaa…` non si può più modificare né cancellare dall'interfaccia.

**Riproduzione:**
```ts
validateRecord({ collection: "foods", id: "aaaaaaaa-0000-4000-8000-000000000001",
  data: { id: "bbbbbbbb-0000-4000-8000-000000000002", name: "Rice", basis: "g", per100: { kcal: 350 }, source: "user" },
  hlc: "001800000000000:000000:dev-b", deleted: false }, ALL_DOMAIN_COLLECTION_SCHEMAS).ok // true
```

**Correzione suggerita:** per le collezioni il cui dato ha un `id`, lo schema verifica `data.id === record.id`, e il record che non lo rispetta va in quarantena. Cambia la firma di `CollectionSchemas` (che deve ricevere anche la chiave), quindi serve l'approvazione della principale (API pubblica).

---

## M5 — Medio: la scorta dipende dall'ordine dei movimenti nello stesso giorno

**Dove:** `packages/domain/src/ledger.ts:119-140` (`stockLevel`): l'ordinamento è per giorno e poi per indice d'ingresso. `LocalStore.list` restituisce i record ordinati per **id** (UUID casuale).

**Cosa succede:** un acquisto di 500 g e un consumo di 100 g nello stesso giorno danno `available 400 / unaccounted 0` oppure `available 500 / unaccounted 100`, secondo l'ordine. L'app lo aggira in `apps/web/src/features/pantry/kitchen.ts:136-167` (`sanitizeLedger`: le aggiunte prima), ma il dominio non lo garantisce. `autoPlan` (`autoplan.ts:704`, attraverso `projectFood`) e ogni chiamante futuro ricevono numeri che dipendono dagli UUID. È anche logica parallela in UI.

**Riproduzione:**
```ts
stockLevel([eat, buy], { foodId: "rice", baseUnit: "g" }) // available 500, unaccounted 100
stockLevel([buy, eat], { foodId: "rice", baseUnit: "g" }) // available 400, unaccounted 0
```

**Correzione suggerita:** spostare nel dominio la regola dell'ordine giornaliero (aggiunte, poi prelievi, poi id) dentro `stockLevel`, eliminare l'ordinamento da `sanitizeLedger` e aggiungere un property test «permutare i movimenti non cambia il risultato».

---

## B1 — Basso: ammanco fantasma nella proiezione

**Dove:** `packages/domain/src/projection.ts:58-80`. **Riproduzione:** base `kg`, acquisto di 0,3 kg, piano di 0,1 kg + 0,2 kg nello stesso giorno: `toBuy = 5.551115123125783e-17` e `firstShortfall = "2026-10-02"`. **Correzione:** confrontare con una tolleranza relativa (o lavorare in interi di unità minima) prima di decidere che c'è un ammanco, e azzerare il residuo sotto la soglia.

## B2 — Basso: `formatQuantityText` non si rilegge

**Dove:** `packages/domain/src/quantitytext.ts:88-95` contro `:162-167`. Il commento promette «The text that `parseQuantityText` reads back to the same quantity». **Riproduzione:** `formatQuantityText(qty(1.125,"kg"))` dà `"1,125 kg"`, e `parseQuantityText("1,125 kg")` restituisce `ambiguous-number`. Lo stesso succede con 2,375 l. Il test di proprietà (`quantitytext.test.ts:186-188`) esclude esplicitamente questo caso invece di correggerlo. **Correzione:** per tre decimali, `formatQuantityText` scrive un formato non ambiguo (per esempio `1125 g`, o un quarto decimale `1,1250`), oppure rifiuta con `unrepresentable`; poi va tolto il filtro dal test.

## B3 — Basso: `LocalStore.restamp` è codice morto, sync usa una copia

**Dove:** `packages/data/src/store.ts:96-103`, `memory-store.ts:77-95`, `idb-store.ts:121-137` (implementato e coperto dal contratto) contro `packages/sync/src/local.ts:84-111` (`restampFuture`). Quest'ultimo reimplementa la stessa operazione con `replaceAll`, che copia l'intero archivio in un punto di ripristino e poi lo cancella. Il tipo `Restamp` è duplicato. Il commento in sync dice «Until @sinew/data offers one», ma l'operazione esiste già. **Verifica:** `grep -rn "\.restamp(" packages apps/web/src` trova solo il contratto di test. **Correzione:** `restampFuture` chiama `store.restamp(...)` e si eliminano il percorso con `replaceAll` e il tipo duplicato. Tocca il protocollo di sync, quindi decide la principale.

## B4 — Basso: `isMonday` triplicato

`packages/domain/src/mealplan.ts:283-290` (esportato), `trainingplan.ts:311-313`, `activities.ts:173-175`: la stessa formula `((toDayNumber(day)+3)%7+7)%7` in tre posti (regola 8). **Correzione:** una sola funzione in `calendar.ts` (`weekdayIndex`, `isMonday`, `mondayOf`) usata ovunque.

## B5 — Basso: messaggi OFF non tradotti in interfaccia

`packages/data/src/off-records.ts:16-59` dichiara che «the UI chooses its own words from `kind`». Invece `apps/web/src/features/foods/off/OffPreviewPage.tsx:70` e `OffSearchPage.tsx:101` mostrano `state.error.message` per ogni `kind` diverso da `network` («Product not found on Open Food Facts», «Open Food Facts asked to slow down (HTTP 429)»…): testo inglese fisso per un utente italiano. **Verifica:** lettura dei due rami JSX. **Correzione:** un messaggio i18n per ogni `kind`, e `message` resta solo per i log.

## B6 — Basso: quantità senza limite superiore

`parseQuantityText("999999999999999999999999 g")` dà `{ amount: 1e24, unit: "g" }`. `createQuantity` accetta qualunque finito. Esiste il codice `out-of-range`, ma non scatta mai sull'input. **Correzione:** un limite di plausibilità per unità nel parser (per esempio 1.000 kg o 1.000 l), deciso dalla principale.

---

## Sospetti non verificati

1. **`putRecords` non è «una sola operazione» quando un record è `stale`** (`context.ts:59-69`): lo store scrive gli altri record del lotto e la funzione restituisce `err("stale")`. Un pasto registrato senza il suo movimento sarebbe possibile. Non ho riprodotto un percorso reale verso `stale` (servirebbe una riga con stamp più alto dell'orologio, per esempio dopo `SyncClock.rewind`).
2. **`dietReport.topByFrequency`** (`checkin.ts:430-436`): un alimento con kcal ignote compare con `kcal: 0` e `energyShare: 0`, non `null`. È documentato («known part only») ma viola lo spirito di null ≠ 0. Non l'ho riprodotto con un report completo.
3. **`autoPlan`, confronto dei pasti:** `autoplan.ts:722` confronta `i.slot === label` (sensibile alle maiuscole), mentre `habitsForSlot` normalizza in minuscolo. Un pasto bloccato «Lunch» con slot di pianificazione «lunch» potrebbe essere ripianificato sopra. Non riprodotto.
4. **`restampFuture`:** un crash tra `replaceAll` e `deleteRestorePoint` lascia un punto di ripristino `reason: "restore"` che l'utente non ha mai chiesto. Solo lettura del codice.
5. **Importatore R12, percorsi troncati:** `String(key).slice(0, 80)` per chiavi non valide e `.slice(0, 300)` per le sedute pianificate. Due chiavi diverse con lo stesso prefisso darebbero lo stesso id di quarantena (`uuidV5(path)`) o di record, e il secondo payload non verrebbe conservato (`legacy-apply.ts:121-127`, `legacy-plan.ts:84-92`). Servono chiavi di più di 80 caratteri: non ho costruito un backup del vecchio Engine che lo faccia davvero.
6. **`legacy_imports` senza schema:** `LegacyMarkSchema` non è in `ALL_DOMAIN_COLLECTION_SCHEMAS`, quindi i marchi arrivati da remoto o da backup non vengono validati. L'effetto atteso (conflitti spuri al reimport) non è stato riprodotto.
7. **Nessun limite di dimensione per record:** un record da 2 MB (stringa) passa la validazione locale, il backup e il ripristino. Il comportamento di `push_records` su record grandi non è stato misurato.

---

## Aree verificate senza difetti

- **Backup e ripristino**, sia sullo store in memoria sia su IndexedDB (fake-indexeddb), con: chiave `__proto__` in `data` (conservata come proprietà propria, nessun inquinamento del prototipo), surrogato isolato `\ud800`, emoji, `1e308`, `-0`, `5e-324`, stringa da 2 MB, record cancellato (tombstone) e `constructor.prototype` annidato. Il checksum regge, il dato canonico è identico dopo il ripristino, e reimportare lo stesso file dà `written 0, stale 5` senza quarantena.
- **Importatore R12:** l'idempotenza su IndexedDB è già coperta da `legacy-apply.test.ts` (riletto). Gli id degli elementi duplicati in un pasto vengono separati (`~n`). Il round trip `*FromData`/`*ToData` di tutti i record prodotti dalla fixture (11 collezioni) è identico, e i campi sconosciuti e `__proto__` sono tollerati.
- **Segreti nell'importatore:** `withoutSecrets` (`legacy-body.ts:306-330`) confrontato con il sorgente del vecchio Engine (`noKeys`/`keysOf`/`backupData`). Toglie `mapKey`, `intervals.key`, `ai.key`, `ai.services[].key/check` e `ai.hidden`: tutte e sole le chiavi che il vecchio Engine scriveva nelle impostazioni. La bind key S400 viveva solo in `localStorage` (`engine.s400.bindkey`, `scale-live.html`) e non entra nei file. I lettori AI (`ai-records.ts`, `ai-photo.ts`) non mettono in quarantena il testo della risposta, e `aiHttpError` non rimanda indietro il testo del provider.
- **ReDoS e input ostili:** con 100.000 caratteri `parseScript`, `icuDescriptionToWorkout`, `findJsonObjects`, `parseAiFoodEstimate`, `parseAiPhotoFood`, `parseOffJson` e `planLegacyImport` impiegano al massimo circa 36 ms; `aiNumber` (64 caratteri) e `parseQuantityText` (100 caratteri) ripetuti 1.000 volte meno di 5 ms. Nessuna regex con backtracking catastrofico.
- **Calendario** (algoritmo di Hinnant, anni bisestili, fine mese), **HLC** (formato, rollover del contatore, `observe`), **`createQuantity`/`createMoney`** (negativi, NaN, unità e valute sconosciute rifiutati con `Object.hasOwn`).
- **Regole:** nessun `any`, `eslint-disable` o `@ts-ignore` nei sorgenti (solo `@ts-expect-error` motivati nei test), nessun colore nel dominio, e fixture sintetiche (`FAKE_KEY` segnaposto).

## Note per la riproduzione

I test temporanei usati stanno nella cartella scratch della sessione, non nella repo. Per rifarli: un `vitest.config.mjs` con alias `@sinew/domain|data|sync` verso `packages/*/src/index.ts`, il binario `packages/data/node_modules/.bin/vitest` e `fake-indexeddb/auto` per IndexedDB. Per il server: `initdb` temporaneo, poi `supabase_stub.sql`, la migrazione e `helpers.sql` come in `supabase/tests/run.sh`.
