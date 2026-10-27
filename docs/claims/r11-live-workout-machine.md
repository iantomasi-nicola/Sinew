task: R11 Macchina a stati di Workout Live (dominio puro): linea del tempo dal parser, avvio, serie fatte, riposi, pausa/ripresa, terminazione e salvataggio sempre possibili, annullo, ripristino dopo reload, segnali sonori e vocali come eventi puri
owner: sessione Claude «01EdSFFM» (secondaria), con sub-agenti in worktree locali (integrati e riletti da me prima del push)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/domain/src/liveworkout.ts, packages/domain/src/liveworkout.test.ts
status: review
updated: 2026-10-27
notes: solo funzioni pure o ponti validati, nessuna formula fisiologica; in index.ts si appendono solo gli export.

Note 2026-10-27: integrata `liveworkout.ts` (35 test). Decisioni del sub-agente: eventi extra `begin`/`completeRound`/`markSaved`; `tick` non muta, la UI chiama `settle`; manca lo schema Zod per lo stato ripristinato (da fare nel livello dati: ponte `workout_sessions`).
