task: V0.5 Ricerca e filtri di alimenti e ricette (dominio puro: foodsearch)
owner: sessione Claude «01EdSFFM» (secondaria), notte
branch: agent/search-night (SOLO LOCALE, non pushato)
paths: packages/domain/src/foodsearch.ts, packages/domain/src/foodsearch.test.ts, docs/claims/v05-food-search.md
status: review
progress: 100%
updated: 2026-10-28
notes: Fatto (dominio puro, nessuna UI): searchFoods (+buildFoodIndex riusabile), filterFoods, searchRecipes in packages/domain/src/foodsearch.ts, 50 test (esempi, casi Engine, proprietà fast-check, scala 5 000 alimenti: ~8 ms a ricerca misurati a mano, nel test solo timeout 3 s perché il lint vieta orologi nel dominio). API: righe in coda a index.ts (da approvare dalla principale). Scelte dichiarate: parole in AND e ordine libero (come Engine); refuso 1 edit solo da 5 lettere (TYPO_MIN_LENGTH), mai sui numeri; altra desinenza da 4 lettere (mele/mela, eggs/egg; sostituisce le regole di stemming di Engine, che davano falsi positivi come mel→melanzane); GTIN valido = ricerca solo per codice; nascosti esclusi di default in filterFoods (visibility). NON FATTO / backlog: filtri macro «ricco di proteine/carbo/grassi» di Engine (foodClass: quota energia 30/55/55 % e minimi 8/15/10 g per 100 g) e «verdure» (serve un ruolo che Food non ha); «a casa/non a casa» (serve la dispensa: si compone passando `include`); alias italiani dei nomi inglesi; ricerca per descrizione.
