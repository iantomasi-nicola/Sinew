task: Beta — interfaccia Workout Live (EMOM, AMRAP, circuiti, intervalli di corsa, serie di forza) sulla macchina a stati di packages/domain/liveworkout
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t (lavoro nel worktree locale agent-a7fc49d158592721a, ramo worktree-agent-a7fc49d158592721a, NON pushato)
paths: apps/web/src/features/workout (nuovo), tools/e2e/tests/workout.spec.ts
status: in-progress
progress: 40%
updated: 2026-11-03
notes: |
  IN PAUSA per decisione dell'utente (priorità: pubblicare la V0.5). Segue docs/UI_PLAYBOOK.md e i pattern di packages/ui.
  FATTO (commit wip, typecheck e eslint verdi, NESSUN test ancora eseguito, UI mai vista nel browser):
  - features/workout: model.ts (sessione = stato di dominio + storia di undo, liveView, default delle serie, parse/nudge, formatClock, speechFor), storage.ts (localStorage con Zod: sessione, ultimo istante visto, segnali, bozza script; copia in memoria), cues.ts (WebAudio, vibrazione, voce), useWakeLock.ts, useLiveSession.ts (tick 250 ms dal clock, cue, commit dello stato «settled», ripresa con conferma), phaseText.ts, messages.ts (it+en), Choose.tsx (/workout: script o pianificati, anteprima, avvio), Live.tsx + LivePanel.tsx + SetEditor.tsx + SignalsPanel.tsx + ConfirmPanel.tsx + Summary.tsx (/workout/live: pronto, in corso, pausa, riepilogo con Salva/Scarta/Riprendi, salvato/scartato con Annulla), CSS Module, routes.ts, test-render.tsx (helper dei test).
  - Una riga di rotta in routes.tsx; nav.workout (it+en) e pagina /workout nella destinazione body.
  DA FARE per riprendere:
  1. Test unit (createTestRuntime + Date finta con vi.useFakeTimers({toFake:["Date"])): model.test.ts, storage.test.ts (round-trip Zod), workout.test.tsx (script forza 3x8 Pull-up +10kg rir 2 rest 90s: valori attesi a mano begin T0, Fatto a T0+20 s, recupero fino a T0+110, serie 2 con carico ricordato, fine a T0+260 -> done 2, partial 1, active 260 s, rest 180 s; undo; ripresa da storage con «Termina e salva» = ultimo istante visto; orologio che va indietro; cue 3-2-1 con vibrate/speechSynthesis finti).
  2. Verificare che lo script di esempio in Choose.tsx (EXAMPLE) si parsi; rimuovere chiavi messaggio inutilizzate (pick.facts.durationAbout, pick.startNeedsData, live.refused, live.elapsedInPhase, sum.result.seconds).
  3. Build + budget (JS iniziale ≤110 KB), e2e tools/e2e/tests/workout.spec.ts con page.clock a 390/820/1440 (E2E_PORT=4420), screenshot in 3 palette guardati davvero, axe, bersagli, offline, ricarica e ripresa.
  4. Backlog in coda a docs/LEGACY_MAP.csv (da SNW-420), report con i pattern mancanti di packages/ui: campo multilinea, stepper numerico, display del timer grande, barra di avanzamento, conferma in pagina.
  5. pnpm lint, typecheck, test, build, e2e 3 volte; poi status: review.
