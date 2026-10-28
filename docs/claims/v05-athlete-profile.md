task: V05 Profilo dell'atleta (dominio + ponte dati): altezza, data di nascita o età, sesso, livello di attività dichiarato, con provenienza; un record per utente
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente notturno in worktree /home/user/wt-profile
branch: agent/profile-night
paths: packages/domain/src/profile.ts(+test), packages/data/src/profile-records.ts(+test), packages/data/src/domain-records.ts (solo registro collezioni), packages/data/src/export-tables.ts, packages/data/src/legacy-*.ts (solo se Engine ha un profilo), packages/data/src/test-support/collections.ts, index.ts dei due pacchetti (solo export in coda), test che contano le collezioni, docs/claims/v05-athlete-profile.md
status: in-progress
progress: 35%
updated: 2026-10-28
notes: nessuna formula nuova e nessuna tabella MET; apps/web non toccato (punti di aggancio annunciati in AGENT_HANDOFF).
