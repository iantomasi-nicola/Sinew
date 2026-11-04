task: Beta — interfaccia Workout Live (EMOM, AMRAP, circuiti, intervalli di corsa, serie di forza) sulla macchina a stati di packages/domain/liveworkout
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t (lavoro nel worktree locale agent-a7fc49d158592721a, ramo worktree-agent-a7fc49d158592721a, NON pushato, integrato con il ramo di integrazione il 04/11)
paths: apps/web/src/features/workout (nuovo), tools/e2e/tests/workout.spec.ts
status: review
progress: 100%
updated: 2026-11-04
notes: |
  Fatto: /workout (script digitato/incollato o pianificato di oggi gia' scelto, anteprima con forma e fasi, recupero predefinito) e /workout/live (pronto, in corso, pausa, riepilogo, salvato/scartato con Annulla, ripresa dopo ricarica con conferma).
  Il tempo e' sempre ricalcolato dal clock con la macchina a stati del dominio; la sessione e l'ultimo istante visto stanno in localStorage (Zod); segnali (suono, vibrazione, voce con volumi separati) ricordati sul dispositivo; Screen Wake Lock; Annulla l'ultima (20 passi); terminazione sicura (conferma, salvataggio con il ponte workout_sessions, un errore dello store non perde la sessione).
  Verifiche: lint, typecheck, test web 622/622 (di cui 52 del workout: modello, storage, UI con Date finta), budget JS 103,6 KB / CSS 3,6 KB, e2e completo 3 volte verde (208 prima del merge, 236 x2 dopo), screenshot 390/820/1440 nelle 3 palette guardati.
  Bug trovato con test: un rifiuto dello store durante «Salva» non era gestito (promessa rifiutata, bottone bloccato) -> corretto in Summary.tsx.
  Pattern mancanti in packages/ui (non toccato), in backlog: SNW-420 campo multilinea (vedi anche SNW-442), SNW-421 NumberStepper, SNW-422 Metric hero, SNW-423 barra di avanzamento, SNW-424 conferma in pagina. Altri: SNW-425 audio a schermo bloccato, SNW-426 correzione di una serie chiusa (richiesta al dominio), SNW-427 registro delle sessioni salvate.
  Flake segnalato dal coordinatore (Piano pasti «adds a food found by search ... undoes and redoes», 'Unable to find ... Ripeti: aggiungi Pasta di prova'): visto una volta sotto carico nella suite web completa, verde in isolamento 3 volte e non riapparso nelle 2 esecuzioni successive.
