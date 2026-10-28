task: SNW-285 test differenziali Engine -> Sinew (stessi scenari sintetici, confronto numerico, differenze documentate)
owner: sub-agente Sonnet (worktree wt-diff) per la sessione «sinew-b5»
branch: agent/diff-night (locale, non pushato)
paths: packages/domain/src/differential.test.ts, packages/data/src/differential.test.ts (se serve), docs/DIFFERENTIAL.md, docs/claims/v05-differential.md
status: in-progress
updated: 2026-10-28
progress: 55%
notes: Il legacy si esegue davvero (Chromium + Playwright, build in cartella temporanea con terser/lightningcss finti, nessuna scrittura in /home/user/engine, rete bloccata, fixture sintetiche). Numeri legacy prodotti da uno script di scratchpad e incollati nei test come costanti con riferimento a riga/funzione.
