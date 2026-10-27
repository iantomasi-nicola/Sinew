# AGENTS.md — per ogni AI che lavora su questa repo

**Sinew** è una PWA per atleti ibridi (nutrizione, allenamento, composizione corporea). L'utente scrive in italiano.

Se ti hanno detto solo *«leggi la repo e fai il lavoro»*, procedi così:

1. Leggi **`docs/START_HERE.md`**: contiene la procedura completa (come ricostruire lo stato, scegliere il compito, prenotarlo, lavorare, chiudere, coordinarti con un'altra AI).
2. Leggi **`CLAUDE.md`** (regole permanenti) e **`docs/AGENT_HANDOFF.md`** (stato corrente e prossimi compiti).
3. Esegui `scripts/claims.sh --fetch` per vedere chi lavora su cosa, poi `pnpm install && pnpm check`.

**Se non sei l'AI principale (qualunque altra AI o sessione): leggi anche `docs/AI_BOUNDARIES.md`** — elenca ciò che NON puoi fare (file riservati, scienza, sync, sicurezza, pubblicazione) e quando fermarti; il controllo è anche automatico in CI sui rami `ai/codex/**`.

Regole che non si negoziano: **nessun segreto né dato personale in git, in chat o nei test**; **produzione, PR e merge su `main` solo con conferma esplicita dell'utente**; **mai effort oltre High**; **il vecchio Engine non si modifica**; aggiornamenti passo passo all'utente, in italiano semplice.
