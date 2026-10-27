task: R9 Registro di check-in e report della dieta (dominio puro): pesate con provenienza, serie e media mobile con copertura, consumo effettivo (MealLog) e totali giornalieri, aderenza piano/mangiato, report della dieta (settimana, abitudini, costi), goal con storico
owner: sessione Claude «01EdSFFM» (secondaria), con sub-agenti in worktree locali (integrati e riletti da me prima del push)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/domain/src/checkin.ts, packages/domain/src/checkin.test.ts
status: review
updated: 2026-10-27
notes: integrato (263 test nel dominio). Pesate con provenienza, serie e media mobile con copertura, weeklyChange (dati insufficienti = null), log del mangiato separato dal piano, aderenza, dietReport (medie per giorno registrato, abitudini, costo parziale), goal con achievedOn che non si perde. Solo aggiunte alle API pubbliche del dominio: da approvare dalla principale (AI_BOUNDARIES §1.7).
