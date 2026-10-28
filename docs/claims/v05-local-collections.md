task: V0.5 collezioni solo locali (cache OFF/intervals.icu, stato UI) nello store, mai in outbox, mai al server
owner: sessione Claude «01EdSFFM» (secondaria), notte
branch: agent/local-night (SOLO LOCALE, non pushato)
paths: packages/data/src/{store,memory-store,idb-store,context,ingest,backup,index,local-collections}.ts, packages/data/src/test-support/store-contract.ts, packages/data/src/*local*.test.ts, docs/claims/v05-local-collections.md
status: in-progress
progress: 5%
updated: 2026-10-28
notes: Letto il codice. Disegno: `localOnly` dichiarato alla creazione dello store (createMemoryStore / openIndexedDbStore), esposto su LocalStore; stesso object store `records` (nessuna migrazione), allRecords/outbox/replaceAll/applyRemote le ignorano.
