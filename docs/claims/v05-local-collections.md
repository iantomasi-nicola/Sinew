task: V0.5 collezioni solo locali (cache OFF/intervals.icu, stato UI) nello store, mai in outbox, mai al server
owner: sessione Claude «01EdSFFM» (secondaria), notte
branch: agent/local-night (SOLO LOCALE, non pushato)
paths: packages/data/src/{store,memory-store,idb-store,context,ingest,backup,index,local-collections}.ts, packages/data/src/test-support/store-contract.ts, packages/data/src/*local*.test.ts, docs/claims/v05-local-collections.md
status: review
progress: 100%
updated: 2026-10-28
notes: Fatto e verificato (lint, typecheck, data 654 test, sync 94 test verdi). Vedi sezione «Collezioni solo locali» in AGENT_HANDOFF.md. Resta: collegare localOnly e APP_COLLECTION_SCHEMAS in apps/web/src/data/runtime.ts (fuori dai miei path).
