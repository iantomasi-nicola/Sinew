task: V0.5 UI — schermata di importazione dal backup del vecchio Engine (scegli file, anteprima, conferma, applica, report senza dati personali)
owner: sessione Claude «01EdSFFM» sub-agente impui (worktree /home/user/wt-impui)
branch: agent/impui-night
paths: apps/web/src/features/import, riga di rotta lazy in apps/web/src/routes.tsx, tools/e2e/tests/import.spec.ts, docs/claims/v05-ui-import.md
status: review
progress: 95%
updated: 2026-10-28
notes: nessun file toccato in packages/*, shell/destinations.ts, i18n/messages.ts, token, stili globali.

## Stato
Rotte lazy (una sola voce `/import/*` nella tabella, come Foods): `/import` (scegli file), `/import/preview`, `/import/confirm`, `/import/report`. Il file resta in memoria (mai in rete, mai salvato): un passo aperto senza file torna a `/import`. Anteprima con `planLegacyImport` (conteggi per collezione, parità con differenze, quarantena/scartati/saltati/avvisi per area e codice, dettaglio locale), scelta per le pesate senza origine, dry-run contro lo store. Conferma esplicita (backup di Sinew facoltativo), `applyInChunks` (stesso `applyLegacyImport` a blocchi, stessi totali, orfani corretti, quarantena scritta una volta), report anonimo (Zod: solo conteggi e codici; le somme di grandezze fisiologiche escono solo come esito) copiabile e scaricabile. Voce «Importa da Engine» in Altro. `download()` condiviso in `components/download.ts` (tolto il duplicato di SettingsData).
Test: report/apply/messages/Import (25, fixture sintetica con parola MARKER per provare che nulla passa nel report), e2e `import.spec.ts` x3 viewport. Bundle JS 102,7/110 KB.
Backlog: SNW-380..383. Noto: `src/features/foods/capture/scan.test.tsx` a volte va in timeout a 5 s con tutta la suite in parallelo (passa da solo), non toccato.
