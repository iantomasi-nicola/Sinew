task: SNW-285 test differenziali Engine -> Sinew (stessi scenari sintetici, confronto numerico, differenze documentate)
owner: sub-agente Sonnet (worktree wt-diff) per la sessione «sinew-b5»
branch: agent/diff-night (locale, non pushato)
paths: packages/domain/src/differential.test.ts, packages/data/src/differential.test.ts, tools/differential/legacy-oracle.mjs, docs/LEGACY_MAP.csv (SNW-318..320), docs/DIFFERENTIAL.md, docs/claims/v05-differential.md
status: review
updated: 2026-10-28
progress: 100%
notes: Il legacy si esegue davvero (Chromium + Playwright, build in cartella temporanea con terser/lightningcss finti, nessuna scrittura in /home/user/engine, rete bloccata, fixture sintetiche). Numeri legacy prodotti da uno script di scratchpad e incollati nei test come costanti con riferimento a riga/funzione.

Risultato: 45 test domain + 16 test data (S-01..S-39 uguali, D-01..D-22 differenze) in docs/DIFFERENTIAL.md. Difetto SNW-318 (prezzi importatore) corretto dal coordinatore; aperti SNW-319 (D-04) e SNW-320 (D-13/D-14).
