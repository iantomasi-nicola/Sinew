task: R4b Client di sincronizzazione (packages/sync): SyncAdapter, orologio con correzione offset e rewind, ciclo push/pull con trasporto iniettabile, macchina a stati del primo accesso, adattatore Supabase sottile
owner: sessione Claude «sinew-b5» (principale) — sub-agente Opus, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/sync
status: review
updated: 2026-10-27
notes: integrato (9 commit, 94 test, prova lunga 20 000 scenari in memoria + 2 000 su IndexedDB). NON collegato all'app (apps/web): mancano SyncTiming e LinkStateStore del browser e l'indicatore «dati al sicuro» (SNW-259). Richieste a packages/data (altra sessione): vedi AGENT_HANDOFF «Richieste tra sessioni». Lo spike spikes/r1-sync diventa eliminabile (SNW-240) dopo la revisione.
