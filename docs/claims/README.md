# Prenotazioni dei compiti (claims)

Un file per compito, **un solo file scritto da una sola AI**: così due AI che lavorano insieme non si danno mai conflitti di merge. `scripts/claims.sh --fetch` mostra le prenotazioni di tutti i rami (remoti e locali).

## Formato — `docs/claims/<id-compito>.md`
```
task: R6 Foods & Recipes (primo slice: archivio alimenti)
owner: <chi: es. "Claude sessione cloud 27/10" o il nome dell'AI>
branch: ai/foods/r6-slice1
paths: packages/foods, apps/web/src/routes/foods
status: claimed | in-progress | review | done | abandoned
updated: 2026-10-27
notes: cosa è fatto, cosa manca, come riprendere
```
`branch` è il ramo **remoto** dove sta il lavoro; se il lavoro esiste solo in una copia locale non ancora pushata (es. worktree di un sub-agente in una sessione cloud), scrivi `branch: <nome> (SOLO LOCALE, non pushato)` e **pushalo appena possibile**: finché non è sul remoto, per gli altri non esiste e può andare perso.
`paths` elenca cartelle/pacchetti che **solo tu** modifichi finché il compito è aperto.

## Regole
1. **Prima di iniziare**: `scripts/claims.sh --fetch`. Se un compito (o un path) è già `claimed`/`in-progress` da un altro, **non lo tocchi**: scegli altro o, se serve, chiedi all'utente.
2. **Prenota prima di lavorare**: crea il file, committalo e **pushalo subito** sul tuo ramo. Una prenotazione non pushata non esiste per gli altri.
3. **Aggiorna** `status` e `updated` quando cambia lo stato e a ogni commit significativo.
4. A fine lavoro metti `done` (o `abandoned`, con la ragione in `notes`). I file `done` restano come storico; quando il ramo è unito si possono cancellare.
5. Un file solo per compito; non modificare le prenotazioni altrui (se una è ferma da giorni, segnalalo all'utente).
6. File **condivisi** (`pnpm-lock.yaml`, `docs/LEGACY_MAP.csv`, `docs/AGENT_HANDOFF.md`): modifica poco e appendi in fondo. Nei conflitti di `LEGACY_MAP.csv` tieni entrambe le righe; il lockfile si rigenera con `pnpm install`, mai a mano.
