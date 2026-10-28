task: V05 Profilo dell'atleta (dominio + ponte dati): altezza, data di nascita o età, sesso, livello di attività dichiarato, con provenienza; un record per utente
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente notturno in worktree /home/user/wt-profile
branch: agent/profile-night
paths: packages/domain/src/profile.ts(+test), packages/data/src/profile-records.ts(+test), packages/data/src/domain-records.ts (solo registro collezioni), packages/data/src/export-tables.ts, packages/data/src/legacy-*.ts (solo se Engine ha un profilo), packages/data/src/test-support/collections.ts, index.ts dei due pacchetti (solo export in coda), test che contano le collezioni, docs/claims/v05-athlete-profile.md
status: review
progress: 100%
updated: 2026-10-28
notes: nessuna formula nuova e nessuna tabella MET; apps/web non toccato (punti di aggancio e test da cambiare in AGENT_HANDOFF, sezione «Profilo dell'atleta»).
  Verificato: pnpm lint, pnpm typecheck, test domain 1122, data 796, science/sync verdi. Rosso noto e atteso: apps/web Energy.test.tsx:124 (il gate ora rifiuta un profilo invalido) — lo corregge la principale all'integrazione.
