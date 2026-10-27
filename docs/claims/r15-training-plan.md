task: R15 Pianificatore degli allenamenti (dominio puro): sposta, copia, cambia, scambia, stato «da inviare a intervals.icu» esplicito
owner: sessione Claude «01EdSFFM» (secondaria), con sub-agenti in worktree locali (integrati e riletti da me prima del push)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/domain/src/trainingplan.ts, packages/domain/src/trainingplan.test.ts
status: review
updated: 2026-10-27
notes: integrato (221 test nel dominio). Aggiunte rispetto alla richiesta: queueForSend (rende inviabile un local-only), markDeleted, validazione di id/externalId doppi, finestra opzionale in mergeRemote; un remoto nuovo prende l'id intervals:<externalId>. Nessuna rete: l'invio resta un piano d'azione, da confermare con «Send to intervals.icu» nell'interfaccia.
