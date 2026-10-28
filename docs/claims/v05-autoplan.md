task: V0.5 Auto-plan puro e deterministico del dominio (scelta pesata con seme + minimi quadrati sulle quantità, report ai target)
owner: sessione Claude «01EdSFFM» (secondaria), notte
branch: agent/auto-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/autoplan.ts, packages/domain/src/autoplan.test.ts, packages/domain/src/index.ts (solo aggiunte in coda), docs/claims/v05-autoplan.md
status: in-progress
progress: 40%
updated: 2026-10-28
notes: autoplan.ts scritto (scelta pesata con seme Park–Miller, discesa a coordinate esatta con limiti e target a cerniera, arrotondamento + rifinitura a passi, report con targetDeltas). Typecheck e lint del file verdi. Seguono i test.
