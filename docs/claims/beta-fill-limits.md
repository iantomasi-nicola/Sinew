task: «Riempi i buchi» verso i LIMITI del giorno (SNW-601, proposta SNW-950): ruolo e intervallo di porzione opzionali su Food, quote per pasto, candidati dai dati, FillSheet con scelta della fonte
owner: sub-agente Opus «beta-fill-limits»
branch: ai/beta/fill-limits (SOLO LOCALE, non pushato)
paths: packages/domain/src/{food,autoplan,fillplan,proposal}.ts(+test), packages/data/src/{domain-records,export-tables}.ts(+test), apps/web/src/features/foods/{FoodForm.tsx,Foods.module.css,messages.ts,lib/food-form.ts}, apps/web/src/features/mealplan/{fill.ts,FillSheet.tsx,url.ts,messages.ts}, tools/e2e/tests/fill-limits.spec.ts
status: review
progress: 100%
updated: 2026-11-11
notes: backlog SNW-980..985, porte e2e 5361-5363.

done:
- Dominio: `Food.role` (FOOD_ROLES spostato da autoplan.ts a food.ts, stesso export pubblico) e `Food.portion` {min,max} facoltativi, validati (`invalid-role`, `invalid-portion`). `fillplan.ts`: `fillCandidates`, `fillShares`, `fillTowardLimits` = autoPlan(source targets, mode fill) + taglio rigido sotto ogni massimo, ripetuto fino al punto fisso (quindi idempotente). Test di proprietà fast-check: mai oltre un massimo, porzioni nel range e arrotondate, deterministico, idempotente.
- Data: Zod `role`/`portion` nullish (record e backup vecchi invariati, nessuna migrazione), scrittura solo se presenti, export a tabelle con role/portionMin/portionMax/portionUnit, fixture «every collection» con i campi nuovi.
- Web: scheda alimento con «Ruolo nel piano» sulla riga delle Note e «Porzione min/max» solo quando c'è un ruolo (altezze di foods.spec invariate: 1675/1180/900 px). FillSheet con «Dalle abitudini | Verso i limiti del giorno» (`from=limits` nell'URL), anteprima voce per voce, kcal «dopo» per giorno, note su porzioni dedotte e alimenti esclusi, un solo passo annullabile.
- Decisioni (quote 25/10/35/10/20, porzioni prudenti per ruolo, composizione dei pasti, obiettivo) in docs/PRODUCT_SPEC.md, sezione «Riempi i buchi verso i limiti».
limiti noti: solo alimenti (non ricette, SNW-980); quote non modificabili dall'utente (SNW-981); seme fisso (SNW-982); con limiti lontani le porzioni restano al massimo dell'intervallo e il foglio non dice ancora perché (SNW-985).
