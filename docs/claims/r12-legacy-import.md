task: R12 Importatore dal vecchio Engine (dry-run, parità, idempotenza, quarantena)
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente in worktree locale /home/user/wt-r12
branch: agent/r12-night (SOLO LOCALE, non pushato)
paths: packages/data/src/legacy-*.ts, packages/data/src/test-support/legacy-fixture.ts, packages/data/src/index.ts (solo export in coda), docs/claims/r12-legacy-import.md
status: review
updated: 2026-10-28
notes: vedi sotto. API pubblica di @sinew/data: SOLO aggiunte (export in coda a index.ts), nessun cambio a contratti esistenti; nuova collezione sincronizzata `legacy_imports` (marche di possesso) da approvare dalla principale.

# R12 — importatore dal vecchio Engine

## Cosa c'è
- `planLegacyImport(raw, options)` (`legacy-import.ts`): funzione **pura e sincrona**, non scrive. Restituisce record da creare, quarantena (motivo di una riga + payload originale), scartati per decisione, saltati (con motivo), avvisi, campi non mappati (conteggi), conteggi per collezione, confronto di parità (`parity`) e giorni del piano con energia diversa (`dayParity`).
- `applyLegacyImport(ctx, plan, { dryRun })` (`legacy-apply.ts`): scrive con `putRecord` (validazione + orologio, quindi outbox), mai logica parallela. **Possesso per record** (ADR 0005) con marche nella collezione sincronizzata `legacy_imports` (impronta SHA-1 dei dati scritti dall'ultimo import):
  - assente → creato; dati uguali → non scrive nulla (**importare due volte = stato identico**, testato su memoria e IndexedDB);
  - riga vecchia cambiata e record intatto in Sinew → aggiornato;
  - record modificato/cancellato in Sinew e riga vecchia invariata → resta com'è (`keptSinew`);
  - modificato/cancellato in Sinew **e** riga vecchia cambiata → **conflitto** riportato, nulla sovrascritto;
  - righe sparite dal file → `orphans` riportati, **mai cancellati**.
  La quarantena va nello store con id deterministici (non si duplica reimportando).
- Id deterministici: UUID v5 (`legacy-ids.ts`, SHA-1 scritto qui e verificato con proprietà contro `crypto.subtle`, più il vettore pubblicato DNS/www.example.com) del percorso legacy (`foods/<id>`, `days/<data>/<pasto>/<item>`, `weigh_ins/<data>`, …).
- Ogni record passa da factory del dominio → `*ToData` → riletto con `*FromData` prima di entrare nel piano.
- Test: `legacy-import.test.ts` (mappature, parità calcolata a mano a due vie, file non validi, proprietà fast-check su input ostili: qualsiasi valore, campi sostituiti a caso, `__proto__`/`constructor`, numeri enormi/NaN/Infinity, parti del tipo sbagliato) e `legacy-apply.test.ts` (scrittura, idempotenza memoria+IndexedDB, dry-run, aggiornamento parziale, conflitti, orfani, import interrotto, proprietà su sequenze di import). Fixture **sintetica** in `test-support/legacy-fixture.ts`.

## Formato letto (da `source/engine.html` del vecchio Engine, sola lettura)
- File `engine-backup-AAAA-MM-GG.json` di `backupData()`: `{ app: "Engine"|"Fuel", version ≤ 3 (BK_VERSION), exported, settings, foods, recipes, days, logm, train, body, shop, photos? }`. Accettati anche: la copia del dispositivo (`localStorage["fuelplanner.v1"]`, senza busta) e le righe di `engine_docs(path, data)` (`settings|shop|body|train`, `lib/<tipo>/<id>`). Versione > 3 o non intera: rifiutato.
- `foods[id]`: `name, brand, barcode, unit g|ml, per {kcal,p,c,f,fib,sug,sat,salt,+micro}, servings [{l,g}], pack, countable, source custom|off|label|ocr|ai|builtin|builtin-edit, est, hidden, cat, role, meals, fav, noPlan`.
- `recipes[id]`: `name, servings, ingredients [{food,g}], note, time, hidden`.
- `days[data]`: `meals {pasto: [item]}, lock {pasto: true}, adj, override, training`; item `{id, kind food|recipe|quick, ref, qty (g/ml o porzioni), eaten, snap, took, m}`.
- `logm[AAAA-MM].days[data]`: `weight, weightSrc man|icu, estW, bf, bfSrc, bfIcu, planned [{ext "icu-…", sport, note, min, km, script, dirty, pushNew}], plannedDel, workouts, wsess, sleep, rhr, hrv, steps, water, caff, supp, jr, nap/naps/napAt`.
- `body {w {data: kg}, m, photos}`, `train {goals [{id, kind weight|bf|run|reps|rm|hold|waist, target, startVal, start, due, doneOn, km, ex, name}], tests, pbs, calis, …}`, `shop {pantry {cibo: {g, exp, pw, pk, u}}, buys, prices, extras, checked, receipts, rcMap, …}`.

## Mappatura
foods → `foods` · recipes → `recipes` · item del piano → `plan_items` (+ `meal_log` se `eaten`, con `plannedItemId`) · `shop.pantry` → un movimento `correction-add` per cibo nel giorno dell'export · `body.w` + `logm.weight/bf` → `weigh_ins` (uno al giorno; il registro vince su `body.w`, come `weightsSeries`) · `train.goals` (solo peso e % grasso) → `goals` · `logm.planned` → `planned_workouts` (con `externalId` di intervals.icu). **Allenamenti fatti e record (v05-training-history)**: `logm.workouts` → `activities`, UNA fonte per sessione: registrata da dispositivo (`ext`/`exts` `icu-a-<id>`) → `intervals` con lo STESSO id che darà la lettura di intervals.icu (nessun doppione); registrata col vecchio player (`sid` + `wsess`) → `app`; altrimenti `manual`. `train.calis` (max ripetizioni, tenute, nRM misurati con zavorra), `train.pbs`, `train.tests` di tipo Race e `train.circuitLog` → `personal_records`, solo se erano un record quando registrati (giudica `suggestRecords` del dominio, in ordine di data); gli altri sono saltati con il valore non battuto. I rifiuti del player (`wsess[].rec[].no`) → `record_dismissals`. Quarantena: `topSets` (scelti col ranking e1RM stimato, RIR 0 anche se ignoto: non sono massimali misurati, SCI-TR-04), test di corsa non Race, gare su distanze non standard, test non noti, durata mancante, sessioni intervals.icu senza id. Nessun 1RM stimato è salvato né calcolato. Tutto il resto → quarantena per riga.
**Scartati per decisione (G3, 27/10)**: pisolini/batteria (`nap*`, `settings.feat.battery`), stima del sonno (`settings.sleep`), scontrino (`shop.receipts/rcMap/rcTodo`), contaflessioni (`settings.player.pushCount`). Il sonno *misurato* (`logm.sleep`) non è la stima: va in quarantena.
**Chiavi API** nel file: tolte da ogni payload, solo un avviso (portarle sul dispositivo è SNW-242).

## Decisioni da confermare (utente / AI principale)
1. **Pesate senza `weightSrc`** (dati vecchi): oggi in quarantena (provenienza ignota); opzione `unknownWeightSource: "manual"` per prenderle come manuali. `body.w` (peso del setup) è preso come manuale.
2. **Alimenti di serie del vecchio Engine** (`BUILTIN_RAW`, non nel backup): ricette e pasti che li usano vanno in quarantena. L'opzione `referenceFoods` + `builtinFoodSource` li risolve, ma portare quella tabella è una decisione (dati del vecchio codice, provenienza non dichiarata).
3. **Item mangiati** → sia `plan_items` sia `meal_log` collegato (nel vecchio piano e registro sono la stessa riga). Alternativa: solo `meal_log` per i giorni passati.
4. **Ricette con porzioni non intere** (es. 1,5): in quarantena (Sinew vuole porzioni intere; riscalare cambierebbe i pasti che le usano).
5. **Istantanea `snap`** di una ricetta mangiata diversa dalla ricetta attuale: il registro usa la ricetta attuale; l'istantanea va in quarantena (la parità del giorno lo mostra).
6. **0 sui nutrienti facoltativi** (fibre, zuccheri, saturi, sale) salvati prima di F-09: importati come 0 noto (non distinguibili da uno 0 vero).
7. **Goal**: importati solo peso e % grasso; corsa (VDOT, serve la formula R-SCI), ripetizioni/1RM/tenute/vita in quarantena: al `Goal` di Sinew mancano esercizio, distanza e nome.
8. Nuova collezione sincronizzata `legacy_imports` (marche di possesso): serve l'ok della principale (nessun cambio a server o RLS, è una collezione come le altre).

## Cosa manca / limiti dichiarati
- Nessuna collezione in Sinew per: misure corporee, registrazioni del vecchio player (`wsess`, struttura diversa da `WorkoutSession`: restano in quarantena, la sessione è comunque un'attività), wellness (sonno, FC a riposo, HRV, passi, acqua, caffè, integratori, diario), prezzi, acquisti, extra della spesa, profilo/impostazioni, scadenze della dispensa (`exp`), porzioni etichettate dei cibi (`servings` oltre al pezzo): restano in quarantena (o nei conteggi `unmapped`), recuperabili quando le collezioni esisteranno.
- Voci rapide (`quick`, solo calorie) in quarantena: Sinew non ha ancora il «pasto fuori piano».
- Sessioni pianificate senza `ext`/id: id dal contenuto; se cambiano nel vecchio Engine, un reimport crea una sessione nuova (la vecchia diventa orfana, riportata).
- Conflitti: riportati ma non c'è ancora un flusso per risolverli (UI); una voce di quarantena tolta a mano ricompare reimportando lo stesso file.
- Foto (SNW-145) e chiavi (SNW-242) fuori da questo importatore. Lettura dal Supabase del vecchio progetto: l'importatore accetta le righe `engine_docs`, ma il collegamento (sola lettura, in memoria) non è fatto.
- Nessuna UI: il flusso «scegli file → anteprima (dry-run + parità) → importa» è da fare in `apps/web`.
- Verifica: `pnpm lint`, `pnpm --filter @sinew/data typecheck`, `pnpm --filter @sinew/data test` verdi (379 test). Non pushato.
