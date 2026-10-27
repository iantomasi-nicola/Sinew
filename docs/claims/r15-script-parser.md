task: R15 Parser degli script di allenamento (stile intervals.icu esteso per forza e calisthenics) con anteprima a barre per sport (dominio puro)
owner: sessione Claude «01EdSFFM» (secondaria), con sub-agenti in worktree locali (integrati e riletti da me prima del push)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/domain/src/script.ts, packages/domain/src/script.test.ts
status: review
updated: 2026-10-27
notes: integrato (288 test nel dominio). Grammatica: titolo, passi a tempo/distanza con zone Z1-Z7, % di pace/ftp/hr con rampe, rpe, riposi, forza e calisthenics NxM con carico (+kg, -kg assistito, %1RM, bw), rir, riposo, EMOM/AMRAP/circuiti annidabili fino a 8 livelli; errori con riga e colonna; round-trip parse∘print verificato su 1000 casi. Non supportato (nel backlog): passo min/km come target, riposo a distanza, rampe a zone, tempo per ripetizione, EMOM 'every', commenti. Le soglie delle zone NON stanno qui: restano a R-SCI/packages/science (l'anteprima usa solo una scala di disegno). Nuove API pubbliche del dominio: da approvare dalla principale.
