task: rifiniture di «Riempi i buchi verso i limiti»: motivi del limite non raggiunto (SNW-985), ricette come candidati (SNW-980), quote per pasto modificabili (SNW-981), «altra proposta» e dispensa (SNW-982/983)
owner: sub-agente «beta-fill-followups»
branch: ai/beta/fill-followups (SOLO LOCALE, non pushato)
paths: packages/domain/src/{fillplan,recipe}.ts(+test), packages/data/src/{domain-records,export-tables,fill-preferences-records}.ts(+test), apps/web/src/features/{mealplan,foods}/**, tools/e2e/tests/{fill-followups,fill-limits}.spec.ts, tools/e2e/tests/support/fill-limits-data.ts
status: review
progress: 100%
updated: 2026-11-12
notes: backlog SNW-1010..1015 (SNW-980/981/982/983/985 fatti), porte e2e 5390-5392. Limiti noti: una ricetta copre una sola parte del pasto; esclusioni senza interfaccia; Ripristina quote senza Annulla.
