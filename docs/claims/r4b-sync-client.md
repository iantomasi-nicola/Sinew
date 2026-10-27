task: R4b Client di sincronizzazione (packages/sync): SyncAdapter, orologio HLC con correzione offset e rewind, ciclo push/pull con trasporto iniettabile, macchina a stati del primo accesso, adattatore Supabase sottile
owner: sessione Claude «sinew-b5» (sub-agente Opus in worktree, integrato e riletto dall'orchestratore)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/sync
status: claimed
updated: 2026-10-27
notes: nuovo pacchetto; USA in sola lettura le API pubbliche di packages/data (di un'altra sessione) e di packages/domain senza modificarle. Se serve un cambio in packages/data lo segnalo in questa nota invece di farlo. Specifica: docs/adr/0002-sync.md, supabase/ (funzioni SQL), spikes/r1-sync (invarianti P1-P5).
