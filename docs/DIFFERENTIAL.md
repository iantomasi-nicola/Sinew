# DIFFERENTIAL — test differenziali Engine → Sinew (SNW-285)

Stessi dati sintetici, due motori: il vecchio Engine (sola lettura) e il dominio di Sinew. Dove i numeri coincidono lo dice un test; dove differiscono **per scelta o per correzione** la differenza è scritta in un test `D-xx` con valore legacy, valore Sinew e motivo. Una regressione legacy non diventa specifica (CLAUDE.md, Smart Legacy Reuse).

## Come è stato fatto (e cosa è stato davvero eseguito)

- **Legacy eseguito, non letto.** `tools/differential/legacy-oracle.mjs` costruisce Engine (commit `3c5ffde`) in una cartella temporanea, lo apre in Chromium con la rete bloccata sulla sua fixture sintetica (`tests/fixtures/synthetic.js`: riso, pollo, olio, una ricetta, piano di 7 giorni) e chiama le sue funzioni (`recipeTotals`, `dayTotals`, `dayNut`, `weekNut`, `shoppingRows`, `shoppingCovered`, `stockOn`, `mealCost`, `recipeCost`, `fdPriceViews`, `offToFood`, `foodDupes`, `pantryAdjust`…). Nulla viene scritto in `/home/user/engine`; nessun dato reale, nessuna chiave, Supabase mai toccato. Due esecuzioni consecutive danno JSON identico (28/10/2026). Uso: `ENGINE_DIR=<checkout di Engine> node tools/differential/legacy-oracle.mjs`.
- **Sinew eseguito.** I valori legacy stampati sono le costanti `LEGACY` nei test (con il commento «Engine, executed»). Ogni numero Sinew ha anche una **seconda strada a mano** nello stesso test (somma grammi×valore/100, prezzo/grammo, pacchi×confezione−fabbisogno…).
- File: `packages/domain/src/differential.test.ts` (45 test: S-01…S-31 uguali, D-01…D-14 differenze) e `packages/data/src/differential.test.ts` (16 test: OFF S-32…S-34, D-15…D-21; importatore come ponte S-35…S-38; prezzi importati S-39, D-22).
- Verifica del legacy prima del confronto: dove Engine ha un difetto noto (`LEGACY_REUSE.md` §3, `docs/review/AUDIT_2026-10-26.md`, `docs/NUTRITION_AUDIT.md`) il caso è una differenza `D-xx`, non una specifica.

## Risultati

Stato di verifica: **E+S** = legacy eseguito e Sinew eseguito, con seconda strada a mano; **E+S, solo attuale** = idem, ma il comportamento legacy è un difetto e il suo numero è riportato solo come prova.

### Uguali (stesso numero, stesso scenario)

| ID | Area | Scenario | Legacy = Sinew | Verifica |
|---|---|---|---|---|
| S-01 | Ricetta | nutrienti ricetta intera e per porzione (bowl: riso 200, pollo 300, olio 10 g; 2 porzioni) | 1120 kcal, P 83, C 156, G 18; porzione 560 / 41,5 / 78 / 9 | E+S, mano |
| S-02 | Ricetta | nutriente mai dichiarato resta sconosciuto | fibre 0 noto; zuccheri, saturi, sale: copertura 0 | E+S |
| S-03 | Ricetta | scala ×2 e ×½ | [400, 600, 20] su 4 porzioni; [100, 150, 5] su 1; porzione sempre 560 kcal | E+S, mano |
| S-04 | Piano | totali di un giorno | 1470 kcal, P 90, C 234, G 19 | E+S, mano |
| S-05 | Piano | 7 giorni | 7×1470 kcal, 14 voci | E+S |
| S-06 | Piano | mangiato (flag `eaten` / diario) | 350 kcal, P 7, C 78, G 1 | E+S, mano |
| S-07 | F-09 | giorno somma i soli valori noti e porta la copertura | fibre 10 g su 400/750 kcal (53,3%); 20 g su 800/975 (82,1%) | E+S, mano |
| S-08 | F-09 | niente di noto ≠ «0 g»; zero digitato = zero noto | giorno 3: copertura 0; giorno 4: fibre 10 / sale 0,5 con copertura 1 | E+S |
| S-09 | F-09 | soglia 60% | stesso verdetto con la stessa soglia come parametro | E+S |
| S-10 | F-09 | settimana (giorni ≥ 400 kcal) | copertura 0,764 (1700/2225 kcal), media fibre 13,33 g/giorno | E+S, mano |
| S-11 | F-09 | ricetta con ingrediente parziale | fibre 10 g, copertura 400/750 | E+S |
| S-12 | Costi | costo pasto | pranzo 2,60 € = 260 c | E+S, mano |
| S-13 | Costi | senza prezzo ≠ 0; ricetta parziale; giorno | olio: nessun costo (legacy «n/a»); snack 2,00 € + mancante; giorno 4,60 € parziale | E+S, mano |
| S-14 | Costi | scorta in casa non è denaro da spendere (livello giorno) | 4,30 € da spendere, 0,30 € da dispensa (150 g di riso) | E+S, mano |
| S-15 | Costi | un solo prezzo per piano e lista (senza confezioni) | 3,60 € = totale lista | E+S |
| S-16 | Costi | costo ricetta per porzione | 4,90 € → 2,45 parziale; 5,00 € → 2,50 completo; senza riso 4,60 € → 2,30 parziale | E+S, mano |
| S-17 | Costi | centesimo dispari per porzione | 4,99 € / 2 = 2,50 € (arrotondamento half-up) | E+S |
| S-18 | Prezzo | viste del prezzo nell'editor (kg / confezione / pezzo) | 2,40/kg → 1,20/conf.; 1,99/400 g → 4,98/kg; 1,00/300 g → 3,33/kg; uovo 0,30 → 5,00/kg, 1,80/conf.; senza pezzo/confezione nessun numero | E+S, mano |
| S-19 | Spesa | 1 giorno senza scorta | riso 300 → 1 conf., avanzo 700; pollo 300 → 1, 100; olio 10 → 1, 490 | E+S, mano |
| S-20 | Spesa | 7 giorni | riso 2100 → 3 conf., 900; pollo 2100 → 6, 300; olio 70 → 1, 430 | E+S, mano |
| S-21 | Dispensa | 150 g di riso coprono il piano, il pasto più vicino prima | copre 150, da comprare 150, 1 conf., avanzo 850 | E+S, mano |
| S-22 | Dispensa | scorta > piano | nessuna riga, «coperto» 300 g, restano 100 g | E+S |
| S-23 | Dispensa | 700 g: oggi e domani coperti; settimana | 1400 da comprare, 2 conf., avanzo 600 | E+S, mano |
| S-24 | Dispensa | alimento coperto del tutto | nessuna riga, elencato come coperto (100), restano 400 | E+S |
| S-25 | Spesa | voci mangiate non servono più | 0 righe | E+S |
| S-26 | Spesa | leggere non scrive | ingressi congelati, risultati ripetibili | E+S |
| S-27 | Scenario | 7 giorni: scorta 600, modifica ricetta (pollo 400), mangiato oggi, acquisto | s1 riso [2100,600,1500]; s2 pollo 2800; s3 scorta 300 → 0; s4 riso [1800,300,1500], pollo 2400, olio 60, 1580 kcal mangiate; s5 2 conf. → scorta 2300, giorno 6 = 500; Σfabbisogno = Σcoperto + Σda comprare ad ogni passo | E+S, mano |
| S-28 | Dispensa | mangiare toglie, annullare restituisce | 250 → 150 → 250; ricetta: [500,100] → [300,0] → [500,100] | E+S |
| S-29 | Dispensa | pezzi, confezioni e grammi sono la stessa scorta | (nuovo in Sinew: il legacy aveva solo grammi) | solo S, mano |
| S-30 | Duplicati | marca diversa ≠ duplicato; stesso barcode; stessi valori con stessa marca | come Engine | E+S |
| S-31 | Duplicati | parole in altro ordine, accenti | «complètes pates» = «Pâtes complètes» | E+S |
| S-32 | OFF | sale da sodio ×2,5; il sale dichiarato vince; fibre 0 dichiarato = 0 | sodio 0,4 → sale 1; sale 1,2 con sodio 9 → 1,2 | E+S |
| S-33 | OFF | nutriente non dichiarato = sconosciuto | fibre/zuccheri/saturi/sale null; 100/5/10/2 intatti | E+S |
| S-34 | OFF | confezione, unità, prima marca | 330 ml, «Acme» | E+S |
| S-35 | Ponte | import dei dati nutrizionali sintetici | nulla perso, parità dell'importatore tutta vera | E+S |
| S-36 | Ponte | totali giorno e settimana dopo l'import | 1470 / 90 / 234 / 19 ×7 | E+S |
| S-37 | Ponte | lista della spesa dopo l'import (600 g di riso in casa) | riso [2100,600,1500], pollo [2100,0,2100], olio [70,0,70] | E+S |
| S-38 | Ponte | stato dopo ricetta modificata e oggi mangiato | riso [1800,300,1500], pollo 2400, olio 60, 1580 kcal mangiate | E+S |
| S-39 | Ponte | prezzi importati (con giorno `at`) | pranzo riso 100 g + pollo 200 g = 2,60 € = 260 c | E+S, mano |

### Differenze documentate (non forzate)

| ID | Area | Scenario | Legacy | Sinew | Motivo (riferimento) | Verifica |
|---|---|---|---|---|---|---|
| D-01 | Ricetta | un quarto della ricetta | 0,5 porzioni, [50; 75; 2,5] | `invalid-servings` | porzioni intere (`recipe.ts`); l'importatore mette in quarantena le porzioni frazionarie; la frazione si esprime nella voce di piano (0,5 porzione = 280 kcal) | E+S |
| D-02 | Piano | giorno senza nulla mangiato | 0 kcal | «non registrato» (`null`) | null ≠ 0 (CLAUDE.md regola 4, `intakeSeries`) | E+S |
| D-03 | F-09 | settimana con un giorno sotto 400 kcal | il giorno sparisce, copertura 0,764 | il giorno resta, copertura 0,660 (1700/2575) | il dato mancante abbassa la copertura, non sparisce; nessuna soglia di 400 kcal nel dominio | E+S |
| ~~D-04~~ | F-09 | ricetta con un ingrediente senza fibre dentro una voce di piano | fibre 10 g noti, copertura 0,533 | `planItemNutrients`: fibre `null` per tutta la voce (la ricetta da sola, S-11, conserva il limite inferiore) | scelta dichiarata in `mealplan.ts`; **perde il limite inferiore nei totali del piano** (vedi «Dubbi» sotto) | E+S |
| D-05 | Costi | quota «da dispensa» per pasto | pranzo 2,40 + 0,20, snack 1,90 + 0,10 | solo giorno (4,30 + 0,30) | la proiezione è per alimento e giorno; non portata (nessuna esigenza dichiarata) | E+S |
| D-06 | Costi | 3 ingredienti da 100 g a 3,33 €/kg | 0,999 € (somma di decimali) | 0,99 € (33 c × 3) | `Money` in centesimi; arrotondamento per riga (`money.ts`) | E+S |
| D-07 | Costi | prezzo | mediana degli ultimi 5 acquisti (€ 2/kg con storico 1-2-5) | ultimo prezzo osservato (€ 5/kg) | `FoodPrice` tiene solo il prezzo corrente (`price-records.ts`). Il dominio ora ha `observedPrices` + `priceViews` (`spending.ts`): due viste dichiarate, **ultimo** (proposto: segue subito un cambio reale di prezzo, ma un acquisto anomalo come un'offerta diventa «il prezzo» fino all'acquisto dopo) e **mediana degli ultimi N** (ignora l'anomalo, ma ritarda su un cambio reale; è sempre un acquisto vero, con pari numero il più basso dei due centrali). Con 1-2-5 €/kg: ultimo 5, mediana 2 (stesso numero di Engine). Sono prezzi `observed`, mai confermati da soli; la scelta fra le due viste resta all'utente | E+S |
| D-08 | Dispensa | mangiare ciò che non c'è | scorta 0, il resto dimenticato | scorta 0 e `unaccounted` (70 g / 100 g) | scorta reale = movimenti; l'acquisto mancante si vede, non si nasconde (`ledger.ts`; LEGACY_REUSE §3) | E+S |
| D-09 | Dispensa | pasto registrato dopo giorni | oltre 3 giorni la scorta non si muove (500) | registro cronologico: 400 se la scorta c'era già; 500 + 100 non contabilizzati se la scorta è stata digitata dopo; ieri su scorta digitata oggi: 500 e 200 non contabilizzati | euristica dei 3 giorni sostituita dal registro (`ledger.ts`); da tenere presente per l'import (scorta iniziale = giorno dell'export) | E+S |
| D-10 | Spesa | fabbisogno 1001–1019 g con confezione 1000 g | 1 confezione, avanzo −1…−19 (acquisto più piccolo del bisogno), costo 2,00 € per 1010 g | 2 confezioni, avanzo 999…981, 4,00 € | tolleranza del 2% di Engine = acquisto che non copre il bisogno (LEGACY_REUSE §3 «`n×` arrotondato mentre il carrello contiene 750 g»; `shopping.ts` `wholePacks`) | E+S, difetto legacy |
| D-11 | Spesa | resto ≤ 2% di una confezione dopo la scorta | riga eliminata (515 e 519 con 500 in casa) | riga presente (15 g e 19 g → 1 confezione) | la quantità mostrata è quella reale (LEGACY_REUSE §3 «riga fantasma 0×»); a 21 g entrambi mostrano la riga | E+S, difetto legacy |
| D-12 | Spesa | grammi non interi | 333,4 → 333; 0,4 g → nessuna riga | 333,4 e 0,4 esatti | nessun arrotondamento nel dominio; l'interfaccia arrotonda | E+S |
| ~~D-13~~ | Duplicati | candidato senza marca contro cibo con marca | duplicato per nome | duplicato per nome (motivo `same-name-brand-missing`) | **chiuso** (SNW-320): un nome uguale con la marca presente da una parte sola si segnala; una marca diversa no | E+S |
| D-14 | Duplicati | stessi valori senza marca su entrambi; confezione diversa | 1 duplicato; stessa ricetta con confezione diversa = non duplicato | 0 duplicati; la confezione non si confronta | solo con marca per i valori (meno falsi positivi); `DuplicateCandidate` non ha la confezione | E+S |
| D-15 | OFF | sodio 0,504 g | sale 1,3 (1 decimale) | 1,26 | nessun arrotondamento di precisione | E+S |
| D-16 | OFF | solo kJ (1500) | 359 kcal (intero) | 358,5 (1 decimale), marcato «derivato» | `offmap.ts` `kcal-from-kj` | E+S |
| D-17 | OFF | energia assente, macro presenti | 165 kcal = 4P+4C+9F | `null`, non confermato | `|| 0` e kcal dai macro: NUTRITION_AUDIT F-09, LEGACY_REUSE §3 | E+S, difetto legacy |
| D-18 | OFF | prodotto con solo nome | 0 kcal, `incomplete` | tutto `null`, non confermato | null ≠ 0 | E+S, difetto legacy |
| D-19 | OFF | sale −3; 1000 kcal/100 g | sale 0 (zero «noto»); 1000 kcal accettate | sale `null` con `discarded: [salt]`; `invalid-nutrient` | plausibilità e Zod (`food.ts`, regola 1; LEGACY_REUSE §3 «nessuna plausibilità») | E+S, difetto legacy |
| D-20 | OFF | «12,5» e «abc» dal filo | zuccheri `null` (virgola persa), fibre `null` | zuccheri 12,5; fibre `null` | `looseNumber` legge la virgola decimale | E+S |
| D-21 | OFF | codice a barre con cifra di controllo errata | accettato come id | `invalid-barcode` | GS1 (`normalizeBarcode`) | E+S |
| D-22 | Import | prezzo senza giorno, storico `hist`, prezzi per negozio `st` | `eurPerG` usa `{eur, g}` da solo e la mediana degli ultimi 5 acquisti | prezzo senza `at` in quarantena («price: no valid day»); storico e prezzi per negozio solo come avvisi; un prezzo per alimento | Sinew tiene il prezzo corrente con il suo giorno (`price-records.ts`); vedi D-07 | E+S |

## Difetti e dubbi su Sinew (non di Engine)

1. **SNW-318, importatore R12 — CORRETTO dal coordinatore** (commit «the legacy importer now imports food prices and shopping extras»): trovato da questi test (i prezzi di `shop.prices` finivano in quarantena col motivo obsoleto «no price collection yet» mentre il ponte `food_prices` esisteva). Dopo il rebase, S-39 conferma che il costo del pranzo importato torna a 2,60 €; resta D-22 (prezzo senza giorno, storico, prezzi per negozio).
2. **D-04 (dubbio di progetto)**: nel totale del piano una ricetta con un ingrediente senza fibre/sale rende **tutta** la voce `null` e porta la copertura del giorno a 0, mentre la stessa ricetta fuori dal piano (`recipeNutrients`) dà il limite inferiore con copertura. Due comportamenti per la stessa grandezza: va deciso da chi possiede `mealplan.ts` (a favore del limite inferiore con copertura, come in S-11).
3. **D-13/D-14 (dubbio)**: `findDuplicates` non avvisa se si digita «riso test» senza marca e in dispensa c'è «Test rice» di una marca, né confronta la confezione. Scelta contro i falsi positivi, ma l'avviso manuale può perdersi: da valutare con la UI dei duplicati.
4. **D-09 e import**: la scorta iniziale importata è un `correction-add` nel giorno dell'export; i pasti registrati prima di quel giorno non la riducono (restano «non contabilizzati»). È il comportamento giusto per un registro, ma va detto nel rapporto di import.

## Cosa non è confrontato (e perché)

- **Energia, TDEE, BMR, NEAT, calibrazione**: esclusi dal compito (registro scientifico; `LEGACY_REUSE` §2 riga 17 = solo rendiconto prima/dopo).
- **Parser delle quantità digitate (½, 1 1/2, «mezzo»)** e **parser dell'etichetta**: non esistono ancora in Sinew (LEGACY_REUSE righe 4 e 21); i test legacy (`pantry.test.js`, `f09.test.js` parte etichetta) non hanno controparte.
- **Auto-planner, operazioni sul piano (`meal-plan.test.js`, `m5c`)**: l'auto-planner è REIMPLEMENT futuro; le operazioni (sposta, copia, scambia, ripeti) hanno già test propri in `mealplan.test.ts` e non producono numeri di dominio confrontabili.
- **Prezzi per negozio / offerte, scadenze e previsione «Left on»** (LEGACY_REUSE righe 17-18): non ancora in Sinew. Spesa storica (`spendStats` → `spendBy`, `planCostVsSpend`) ed extra ricorrenti (`recurringExtras`) sono ora nel dominio (`spending.ts`, parte pura, test propri con calcolo a mano e fast-check); non hanno ancora un confronto numerico con Engine.
- **Cache e rete di OFF (`off.test.js`)**: i comportamenti (errore ≠ guasto, cache 10 min, «non trovato» ≠ guasto) sono già coperti dai test di `off-records`; non sono numeri di dominio.
- **`m10c`, `m10d`, `scan-clarity` (parte UI), `food-filters`**: UI o `catGuess` (REIMPLEMENT); nessun numero.
- **Ciò che legacy non sa fare**: pezzi/confezioni come stessa scorta (S-29) è solo Sinew.

## Come ripetere

```
ENGINE_DIR=/home/user/engine node tools/differential/legacy-oracle.mjs > legacy-numbers.json   # rilancia Engine (solo lettura)
pnpm --filter @sinew/domain test    # differential.test.ts
pnpm --filter @sinew/data test      # differential.test.ts
```

I test non dipendono da Engine: le costanti `LEGACY` sono quelle stampate dall'oracolo il 28/10/2026. Se Engine cambia, si rilancia l'oracolo e si confrontano i JSON.

> **SNW-319 chiuso (28/10):** il totale del piano ora lavora sugli ingredienti (`planItemParts`), come `recipeNutrients`: un ingrediente senza il dato abbassa la copertura e la parte nota conta (limite inferiore), come Engine (fibre 10 g, copertura 400/750). Resta invariato `planItemNutrients` (una voce da sola: numero solo se tutti gli ingredienti lo hanno). **Numeri dell'utente che cambiano:** nei giorni con ricette con ingredienti senza fibre/sale/saturi/zuccheri noti, il totale di quel nutriente sale (prima la voce intera contava come sconosciuta) e la copertura del giorno sale; i verdetti «sconosciuto» per soglia di copertura possono diventare «ok/over».

> **Parser delle quantità digitate (28/10):** ora esiste in Sinew (`quantitytext.ts`: frazioni, alias IT/EN, «2 x 125 g»); Engine non aveva un parser (solo `num()` = `parseFloat` che dà 0 se non valido: non ereditato, viola null ≠ 0).

> **Correzioni dell'audit domain/data (28/10, ramo `agent/fix-night`) — numeri dell'utente che cambiano (prima → dopo):**
> - **M1, centesimi a metà:** i costi che cadono esattamente su ½ centesimo ora arrotondano per eccesso come promesso. Esempi: 0,25 €/100 g × 58 g **14 → 15 cent**; 0,15 €/100 g × 410 g **61 → 62**; 0,25 €/kg × 580 g **14 → 15**; 7 porzioni su 10 di una ricetta da 0,45 € **31 → 32**. Al più +1 centesimo per voce; totali di giorno/settimana/spesa salgono di qualche centesimo. Nessun confronto S-xx/D-xx cambia (nessuno cadeva su ½ centesimo).
> - **M2, copertura con energia ignota:** una voce con kcal sconosciute ora pesa 1/n nella copertura (prima pesava 0). Totali invariati; cambiano solo le coperture: kcal di riso 350 kcal + alimento senza kcal **100% → 50%**; gli altri nutrienti scendono quando la voce senza energia non li ha. Effetti: giorni/settimane (`dayTotals`/`weekTotals`), ricette (`recipeNutrients`), verdetti sugli obiettivi (`compareToTargets` dà «sconosciuto» sotto la soglia) e `dietReport.reliable` possono passare da affidabile a non affidabile. Con tutte le energie note nulla cambia (S-07…S-11 invariati).
> - **M5, ordine nel giorno:** acquisto e consumo dello stesso giorno danno sempre la scorta «acquisto prima» (prima dipendeva dagli UUID: 500/100 non contabilizzati oppure 400/0). Con `recordedAt` vince l'ultimo conteggio registrato.
> - **B1:** niente più ammanchi fantasma (`toBuy` 5,5·10⁻¹⁷ → 0, `firstShortfall` → nessuno) né residui «non contabilizzati» di 10⁻¹⁷.
> - **B2/B6:** «1,125 kg» si scrive «1,1250 kg»; una quantità digitata oltre 1000 kg / 1000 l / 1 000 000 pz è rifiutata (prima 1e24 g era valida).
