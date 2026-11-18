task: BF references (SCI-BC-05): più riferimenti esterni (dxa, skinfold, xiaomi_app, other) con scarto mediano su finestra recente + rimozione del battito (heartRateBpm) dalla bilancia
owner: sub-agente Claude (worktree agent-ac4fde493a85c19aa)
branch: ai/beta/bf-references (SOLO LOCALE, non pushato)
paths: packages/science/src/body-composition*, packages/data/src/scale-records*, packages/data/src/export-tables*, packages/data/src/test-support, packages/domain/src/scalemeasurement*, packages/domain/src/s400*, apps/web/src/features/scale, tools/e2e/tests/bia-reference.spec.ts, docs/SCIENTIFIC_METHODS.md, docs/LEGACY_MAP.csv, docs/AGENT_HANDOFF.md
status: review
progress: 95%
updated: 2026-11-18
notes: SCI-BC-05 + body_composition_settings v2 con migrazione + elenco riferimenti + battito tolto; gate in chiusura. Da rileggere dalla principale: prop `wide` di Metric in @sinew/ui (tessera a tutta riga), scelte SCI-BC-05 (mediana, 90 giorni, max 5, confidenza sempre bassa).
