task: Passata di design premium: pattern condivisi (intestazione di pagina, riga di lista, barra azioni, gerarchia dei bottoni, spaziatura/griglia) in packages/ui e applicazione a tutte le schermate di dominio
owner: sessione Claude «sinew-b5» (principale) — sub-agente Opus High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/ui, packages/tokens (solo se serve un token), apps/web/src/styles, apps/web/src/features/*/*.module.css e markup delle schermate, docs/DESIGN_SYSTEM.md
status: in-progress
progress: 25% — token vetro/tipografia e pattern ui (PageHeader, Section, Card a livelli, List/ListItem, ActionBar, SegmentedControl, Metric/Facts, Disclosure, Snackbar, stati) con test; segue shell/navigazione
updated: 2026-10-28
notes: DIREZIONE 28/10 (utente): non «Material classico»; riferimento = vecchio Engine, menu smartphone mezzo glass Apple / mezzo Material, elementi con blur e vetro, super moderna (vedi docs/DESIGN_SYSTEM.md «Direzione visiva aggiornata»). STATO: l'agente abdfed0fdb75f4959 si è fermato al limite d'uso (reset 06:10 UTC): riprenderlo con SendMessage, non lanciarne un altro. richiesta dell'utente 28/10: «il design non è minimamente professionale e premium; bottoni messi a caso non allineati». Si parte ORA (non in V1 stabile). Prima fase: pattern in packages/ui + style guide; seconda fase: applicare a /pantry /shopping /checkin /progress /energy (e /foods /recipes dopo l'integrazione dell'agente v05-ui-foods).
