task: Storico allenamenti e record (ponti personal_records e record_dismissals, importatore R12 degli allenamenti fatti)
owner: sessione Claude «01EdSFFM» (secondaria, sub-agente), notte
branch: agent/train-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/records.ts (+ test), packages/data/src/record-records.ts (+ test), packages/data/src/legacy-train.ts, packages/data/src/legacy-body.ts, packages/data/src/legacy-plan.ts, packages/data/src/legacy-import.ts, packages/data/src/test-support/legacy-fixture.ts, test legacy-*.test.ts, conteggi collezioni nei test, docs/claims/v05-training-history.md (+ righe in coda a packages/domain/src/index.ts e packages/data/src/index.ts)
status: review
progress: 100%
updated: 2026-10-28
notes: verificato dalla radice: `pnpm lint`, `pnpm -r typecheck`, dominio 815 test, dati 644 test verdi. Dominio: RecordDismissal (createRecordDismissal, dismissedKeys, dismissalOf). Dati: ponti personal_records e record_dismissals (ora 17 collezioni in ALL_DOMAIN_COLLECTION_SCHEMAS), legacy-train.ts. Vedi report.
