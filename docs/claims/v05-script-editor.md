task: V0.5 editor degli script allenamento, parte pura: operazioni di modifica immutabili sull'AST, indirizzamento stabile dei passi, «comprensione» come dati (explainWorkout), mappatura barra↔passo dell'anteprima, compatibilità con intervals.icu
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente notturno in worktree locale
branch: agent/wedit-night (integrato); correzione dei test instabili su agent/wfix-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/workoutedit.ts, packages/domain/src/workoutedit.test.ts, docs/claims/v05-script-editor.md; estensione additiva di previewBars (campi path e role) ed export interni intervalSeconds/setWorkSeconds in packages/domain/src/script.ts e script.test.ts (R15, stessa sessione, in review); in index.ts si appendono solo export
status: review
progress: 100%
updated: 2026-10-28
notes: Verificato dalla radice: pnpm lint, pnpm -r typecheck, pnpm --filter @sinew/domain test (33 file, 925 test) verdi. Dominio puro: niente rete, orologio, Math, formule fisiologiche.

Fatto
- `workoutedit.ts`: `StepPath` (indici da `workout.steps` in giù), `stepAt`, `stepPaths`, `isWithin`, `pathKey`. Modifiche che restituiscono `Result<Workout, EditError>` senza mai mutare l'input: `insertStep`, `removeStep`, `duplicateStep`, `moveStep` (+ `movedPath` per riselezionare il passo spostato), `wrapInRepeat`, `unwrapRepeat` (il contenuto resta una volta), `setBlockCount` (ripetizioni/giri/minuti), `setStepLength`, `setIntensity` (zona, % pace/ftp/hr con rampa, rpe, oppure nessuna), `scaleWorkout` (fattore + arrotondamento dichiarato in secondi; distanze solo con `roundMeters`; forza ed EMOM/AMRAP invariati; mai sotto un'unità).
- Giudice unico: ogni modifica è accettata solo se `parseScript(printScript(r))` restituisce `r` (`workoutToScript`): limiti e intervalli restano solo nel parser (Z1–Z7, %, rpe 1–10, profondità 8, ripetizioni totali, 24 h, 1000 km). Errori: invalid-path, wrong-kind, invalid-value, empty-block, empty-workout, into-itself, invalid-workout (con il messaggio del parser).
- `explainWorkout(workout, options)`: totali, fasi, blocchi, passi, tempo per intensità, lavoro/recupero, conteggi (intervalli, serie, giri), pezzi di durata ignota con motivo. Tempo ignoto = `seconds: null` (+ `knownSeconds`), mai 0. Riscaldamento/defaticamento SOLO da etichette (warm-up/warmup/riscaldamento, cool-down/cooldown/defaticamento) sui passi iniziali/finali; senza etichette tutto è «main». Riferimenti (ritmo al 100 %, FTP, FC) solo dal chiamante → `concrete` (s/km, W, bpm). Recupero = solo i riposi, salvo predicato `isRecovery` del chiamante.
- Anteprima: `previewBars` ora porta `path` e `role` di ogni barra (estensione additiva, nessuna duplicazione); `previewSegmentAt(workout, path)` → segmenti di barre consecutive (+ `complete` se l'anteprima è tagliata a 5000 barre).
- Test: esempi, limiti, proprietà (input mai mutato; risultato = parse∘print; edit∘print∘parse = edit; `movedPath`; ogni barra nei segmenti del suo path; totali di explain = `workoutDuration` e = somma delle barre, due strade), round trip intervals.icu dopo modifiche casuali, `buildIcuUpdate` rifiuta un workout modificato non messo in coda (`not-queued`) e dopo `queueForSend` crea il corpo con la descrizione tradotta.
- Legacy (Engine): DISCARD delle stime di riposo/tempo per ripetizione (`estimateTask`/`REST_DEF`, indovinate); recuperati solo i nomi delle sezioni Warmup/Main set/Cooldown e la regola «riscaldamento solo se scritto».

Decisioni da confermare (principale)
1. «% pace» = percentuale della VELOCITÀ di riferimento (come intervals.icu): s/km = riferimento × 100 / %. È una definizione d'unità, non una formula fisiologica; da confermare sulla documentazione di intervals.icu.
2. Nuova API pubblica in coda a index.ts (funzioni e tipi sopra; il tipo fase si chiama `WorkoutPhase` perché `Phase` esiste già in liveworkout). `PreviewBar` ha due campi obbligatori in più (`path`, `role`): chi costruisce barre a mano nei test va aggiornato (oggi nessuno fuori da script.test.ts).
3. Una distanza a % pace con riferimento noto NON diventa tempo da sola: il tempo delle distanze usa solo `secondsPerKm`, come `workoutDuration`/`previewBars`.

Correzione test instabili (agent/wfix-night, 28/10)
- «translates the edited workout back…» (semi 362342306, 2076256711, -227359636): difetto del CODICE. `workoutToIcuDescription` accettava un'etichetta vuota `""`: stampata come niente, tornava senza etichetta. Ora è rifiutata («would be read back differently») in `intervalsicu.ts`; controesempio ridotto come test deterministico.
- «agrees with workoutDuration…» (seme -57200954): difetto del TEST. 3286 barre da mezzo secondo per ~1,15e8 s in tutto si sommano con ~5e-7 s di arrotondamento, oltre la tolleranza fissa a 6 decimali: ora la tolleranza è relativa (1e-12); controesempio ridotto come test. Non era un timeout: 3,2 s erano lo shrinking. La proprietà barra↔segmenti (1,6 s) ora controlla 50 barre per caso invece di 200.
- Verifica: le proprietà rieseguite 40 volte, e i file workoutedit/intervalsicu/script 30 volte, con semi casuali: 0 fallimenti. pnpm lint, pnpm -r typecheck, pnpm --filter @sinew/domain test (1060) verdi.

