task: Collegamenti del Piano pasti: «Salva questo pasto come ricetta» (SNW-860), «Pianifica uno sgarro» lato piano (SNW-643), «riempi i buchi» verso i limiti (SNW-601)
owner: sub-agente Sonnet High «beta-plan-links» (worktree locale)
branch: ai/beta/plan-links (SOLO LOCALE, non pushato)
paths: packages/domain/src/{freeintake,mealplan,checkin,habits,autoplan}.ts(+test), packages/data/src/{domain-records,training-records}.ts(+test), apps/web/src/features/{mealplan,foods}, tools/e2e/tests/plan-links.spec.ts
status: review
progress: 100%
updated: 2026-11-11
notes: FATTO SNW-860 (stato di navigazione /recipes/new, schema Zod recipe-seed) e SNW-643 lato piano (PlanRef kind free, FreeIntake in packages/domain/src/freeintake.ts, FreeLogEntry può adempiere uno sgarro, export con colonne free*). SNW-601 NON fatto: proposta in SNW-950. non tocca features/report, features/progress, features/import. Porta e2e 5330-5339, backlog SNW-950..959.
