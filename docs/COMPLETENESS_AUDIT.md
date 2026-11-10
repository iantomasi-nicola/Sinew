# COMPLETENESS_AUDIT — le sei aree sono complete? (4/11/2026)

Richiesta dell'utente (4/11): «Meal Plan, Dispensa, Spesa, Alimenti, Ricette e Check-in hanno già tutte le funzioni previste o manca qualcuna? Quando sono previste?». Audit di sola lettura sul ramo `claude/sinew-engine2-setup-0xhk4t` (commit `4407583`), nessun codice toccato.

## Metodo e prove
- **Perimetro**: `docs/PRODUCT_SPEC.md` (§2, §2bis, §2ter), `docs/ROADMAP.md` (Must Have V0.5, fette B1–B5), `docs/LEGACY_MAP.csv` (voci K/S/A con target V0.5/V1/V1.1 e richieste dell'utente nelle note).
- **Prova nel codice**: lette le schermate in `apps/web/src/features/{mealplan,pantry,shopping,foods,checkin,progress,today}`, i messaggi (ogni funzione dell'interfaccia ha una stringa) e il dominio in `packages/domain/src`.
- **Prova eseguita**: `pnpm install --frozen-lockfile`, `vitest` di `apps/web` **740/740 verdi**; build di produzione e Playwright su porta 4560 con dati sintetici sugli spec `mealplan`, `pantry-shopping`, `checkin-progress`, `foods`, `chain`, `today`: **phone 38 verdi, tablet+desktop 75 verdi**, 7 saltati (drag di un giorno su telefono/tablet, palette e «barra in basso» solo telefono: per progetto). Non eseguiti: `capture`, `aifill`, `food-photo` (richiedono finta camera e chiavi: letti, non rilanciati) e la prova con dispositivi reali.
- **Legenda**: FATTA = c'è in interfaccia, salva, sopravvive al reload, ha un test; PARZIALE = c'è una parte (scritta cosa manca); ASSENTE = nessuna interfaccia (dove il dominio esiste lo scrivo: «dominio sì, UI no»). Taglie come in ROADMAP (S ≤ ½ g, M 1–2 g, L 3–5 g di lavoro agente). Le percentuali sono stime oneste del perimetro, non di righe di codice.
- **Limite**: il backlog non ha una colonna di stato; lo stato qui sotto viene dal codice, non dalle note del CSV.

## Riepilogo

| Area | Fatte | Parziali | Assenti | Completezza V0.5 (Must Have) | Completezza Beta (tutto V1) |
|---|---|---|---|---|---|
| Piano pasti | 11 | 4 | 13 | **80%** | **40%** |
| Dispensa | 10 | 1 | 7 | **85%** | **55%** |
| Spesa | 11 | 2 | 7 | **85%** | **50%** |
| Alimenti | 14 | 3 | 6 | **95%** | **75%** |
| Ricette | 8 | 3 | 7 | **85%** | **45%** |
| Check-in | 9 | 2 | 8 | **75%** | **35%** |

Risposta breve: **le funzioni di base ci sono e funzionano in tutte e sei le aree** (catena OFF → Alimenti → Ricette → Piano → Dispensa → Spesa → acquisto → consumo → Progress provata da `chain.spec.ts` su tre viewport, anche offline). **Mancano però le funzioni che rendono il Piano pasti e la Spesa «comodi» come in Engine**: auto-plan, modelli di settimana, copia/incolla di un pasto, libreria laterale, costo del pasto, sgarro a kcal, sostituzione di un prodotto in lista, e registrare cosa si mangia fuori dal piano. Il dominio per quasi tutte c'è già (`autoplan.ts`, `weektemplate.ts`, `spending.ts`, `recipeimport.ts`, `habits.ts`): il lavoro è soprattutto interfaccia.

---

## 1. Piano pasti (`/meals`)

| Funzione prevista | ID | Stato | Prova | Versione · taglia · note |
|---|---|---|---|---|
| Vista giorno: pasti, quantità, kcal e macro, scarto dai limiti come numeri | SNW-281, 286 | FATTA | `mealplan.spec.ts` «the day shows quantities…»; `DayView.tsx`, `Deltas.tsx` | — |
| Aggiungi alimento/ricetta a un pasto (ricerca, porzioni, quantità, unità) | SNW-281 | FATTA | `AddSheet.tsx`, `mealplan.test` | — |
| Modifica quantità, togli, sposta in altro pasto | SNW-281 | FATTA | `ItemSheet.tsx` | — |
| «Segna mangiato» (consumo effettivo) e annulla; la dispensa segue | SNW-281, 460 | FATTA | `chain.spec.ts` «what is marked eaten leaves the pantry»; `today.spec.ts` | — |
| Vista settimana a 7 giorni, totali per giorno | SNW-023, 286 | FATTA | `mealplan.spec.ts` «the week has seven days…»; `WeekView.tsx` | — |
| Copia / sposta / scambia giorno; scambia pasti | SNW-023, 368 | FATTA | stesso spec, con undo e reload | — |
| Trascinare un giorno su un altro (desktop) e una voce in un'altra casella | SNW-023, 289 | FATTA (desktop) | spec «a day dragged onto another…» (desktop verde; saltato su touch) | Su telefono/tablet resta il foglio «Copia, sposta, scambia» |
| Annulla/ripeti con cronologia | SNW-023 | FATTA | `planHistory.ts`, spec | — |
| Limiti giornalieri (min/max kcal e macro) e scarto sopra/sotto | SNW-210, 290, 369 | FATTA | `TargetsSheet.tsx`, spec | Il limite vive in un record locale (`nutrition_targets`), non in `@sinew/data` (SNW-369 aperta) |
| Sforamento visibile nella casella del giorno in settimana e nella vista giorno | SNW-210, 290 | FATTA | `Deltas.tsx` (verdetto a parole con segno, numeri col segno, «dato mancante» con copertura), `Templates.test.tsx` «Gap from the limits», `mealplan-templates.spec.ts` | Icone vere al posto dei glifi ▲▼: SNW-823 |
| Fogli come rotte (`?sheet=`), URL per ogni azione | CLAUDE.md reg. 5 | FATTA | `url.ts`, spec | — |
| Voci bloccate: rispettate dalle azioni | SNW-190 | PARZIALE | `locked` nel dominio, lucchetto non impostabile in UI (nessun comando «Blocca»); `ItemSheet.tsx` lo rispetta | Beta · S |
| Abitudini: i cibi più usati salgono nella ricerca | SNW-231 | FATTA (solo ordine) | `habitsOf` in `AddSheet.tsx` | Riempimento dalle abitudini: ASSENTE (SNW-371) |
| Costo del pasto, del giorno e della settimana | SNW-217 | ASSENTE (dominio sì: `planItemCost`) | nessun «prezzo/costo» in `features/mealplan` | Beta · M |
| Auto-plan (giorno/intervallo, no sovrascrittura, proteina diversa) | SNW-048, 049, 104, 188 | ASSENTE (dominio sì: `autoPlan`) | `autoplan.ts` non importato in `apps/web` | Beta · L (impostazioni di pasti e preferenze + revisione della proposta con ProposalReview) |
| Modelli / settimane salvate | SNW-187 | FATTA | `TemplatesSheet.tsx`, `TemplateSheet.tsx`, `templates.ts`; `Templates.test.tsx`, `mealplan-templates.spec.ts` (salva, applica Sostituisci/Unisci con anteprima, un annulla, rinomina, elimina con annulla, ricarica) | I pasti già mangiati e le voci bloccate non si toccano. Aggiorna/duplica, più settimane: SNW-820, 821 |
| Copia/incolla di un singolo pasto (due tasti) | SNW-193, 371 | ASSENTE | — | V0.5 (era nel perimetro del planner) · S–M |
| Libreria laterale con trascinamento di alimenti/ricette; ricetta trascinata = ingredienti | SNW-192, 371, 288 | ASSENTE | — | Beta · M–L |
| Filtro «In casa» nella libreria / «cosa posso cucinare» | SNW-191, 094 | ASSENTE | — | Beta · M (dipende dalla libreria) |
| Sgarro a kcal («Plan a treat») | SNW-137, 208 | ASSENTE | — | V0.5 · M — **serve per «conteggio kcal» reale** (vedi SNW-581) |
| Pasto da descrizione (quick add) | SNW-177 | ASSENTE | — | V1.1 · M (AI) |
| Quantità a mezza/intera confezione nel piano | SNW-213 | PARZIALE | l'unità «confezione» esiste se l'alimento ha `packSize` (`AddSheet`), ma niente scelta rapida ½/1 | Beta · S |
| Allenamenti nella vista settimana (orario, nome) | SNW-130, 287 | ASSENTE | solo pasti | Beta · M |
| Piano fra due date + scorciatoie (prossima settimana, N giorni) | SNW-048 | PARZIALE | navigazione settimana per settimana; niente intervallo libero | Beta · S |
| Registrare cosa si mangia FUORI piano (alimento o kcal libere) | **SNW-581 (nuova)** | ASSENTE | `markEaten` richiede una voce del piano | **V0.5 · M — consigliata prima del 29/11** |
| Quantità mangiata ≠ pianificata | **SNW-582 (nuova)** | ASSENTE | `markEaten` copia `item.ref` | Beta · M |
| Scorciatoia da tastiera / tasto veloce al planner da PC | SNW-195 | FATTA (navigazione, vista, fogli) | `shortcuts.ts` (Alt+Maiusc + tasto, `event.code`), foglio «Scorciatoie» (`?sheet=keys`), `shortcuts.test.ts`, e2e desktop | Frecce tra caselle e «aggiungi al pasto selezionato»: SNW-822 |
| Scarto del MANGIATO rispetto ai limiti, in Piano (giorno e settimana) e in Oggi | SNW-641 | FATTA | `buildDay` (`eatenDeltas`, `coverage`), `Gaps` in `Deltas.tsx`; «da raggiungere» finché il giorno non è finito; unico blocco «Previsto e mangiato» se coincidono | Sull'intera settimana: SNW-824 |
| Costi in rosso se oltre budget, strategia di spesa | SNW-051 | ASSENTE | — | V1.1 |

**Completezza**: V0.5 ≈ 80% (giorno, quantità, kcal/macro, consumato effettivo, settimana semplice: fatti; mancano copia/incolla pasto e sgarro). Beta ≈ 40% (mancano auto-plan, modelli, costi, libreria, allenamenti in settimana).

## 2. Dispensa (`/pantry`)

| Funzione prevista | ID | Stato | Prova | Versione · taglia · note |
|---|---|---|---|---|
| Scorta per alimento da movimenti (acquisto, consumo, correzione, spreco) | SNW-008, CLAUDE.md reg. 3 | FATTA | `pantry-shopping.spec.ts` «the pantry corrects the stock…»; `ledger.ts` | — |
| «Ho contato» / «Ho comprato» / «Spreco» con differenza registrata | SNW-008 | FATTA | `PantryFood.tsx`, spec | — |
| Storico per alimento e annulla (movimento inverso, mai modifica) | SNW-008, 109 | FATTA | spec, «history.undo» | — |
| In casa / riservato dal piano / da comprare | SNW-017 | FATTA | `Pantry.tsx` | — |
| Consumato oltre la scorta registrata (avviso) | SNW-015 | FATTA | messaggio `pantry.unaccounted` | — |
| Quantità a confezioni, pezzi, g/ml | SNW-212 | FATTA | `units.ts` (confezione e pezzo se l'alimento li dichiara) | — |
| Ricerca per nome/marca | SNW-010 | FATTA | `Pantry.tsx` | — |
| Ordinamento A–Z/Z–A, filtri utili, preferenze persistenti | SNW-010 | ASSENTE | solo A–Z fisso (`Pantry.tsx` riga 38) | V0.5 · S |
| Il consumo mangiato esce dalla dispensa | SNW-460 | FATTA | `chain.spec.ts` | — |
| Persistenza, reload, offline | SNW-281 | FATTA | spec su 3 viewport | — |
| Pulsante «Ho usato» (consumo manuale) | SNW-308 | ASSENTE | — | V0.5 · S — comodo per scorte senza piano |
| Previsione «finisce il…» / inventario a data X | SNW-011, 308 | ASSENTE (dominio sì: `projection.ts`) | — | Beta · M |
| Modifica rapida ±½/+1 pack, «Finito» con annulla | (A, legacy) | ASSENTE | solo digitazione | Beta · S |
| Scadenze, confezioni aperte, lotti | SNW-300 | ASSENTE (ADR 0008: V1.1) | — | V1.1 · L |
| Voce nella navigazione | SNW-307 | FATTA | `destinations.ts` (Cibo › Dispensa) — voce backlog obsoleta | — |
| Dispensa → Spesa e Piano collegati | SNW-303 | PARZIALE | colla in `pantry/kitchen.ts` (non nel dominio) | Beta · M, rischio medio (un solo motore) |
| Svuota dispensa / ottimizzatore | SNW-050–052 | ASSENTE | — | V1.1 · L |
| Valuta diversa da EUR | SNW-306 | ASSENTE | `CURRENCY` fisso | V1.0 · S |

**Completezza**: V0.5 ≈ 85%, Beta ≈ 55%.

## 3. Spesa (`/shopping`)

| Funzione prevista | ID | Stato | Prova | Versione · taglia · note |
|---|---|---|---|---|
| Lista generata da piano e ricette, sottraendo la dispensa | SNW-281 | FATTA | spec «the list comes from the plan…»; `shopping.ts` | — |
| Orizzonte in giorni del piano | SNW-016 | PARZIALE | selettore «Quanti giorni»; non «prossima settimana», né intervallo | Beta · S |
| Confezioni intere con quantità e perché («servono X, ne copri Y») | SNW-009, 211 | FATTA | `shop.packs`, `shop.why` | — |
| Spunta «Comprato» → entra in dispensa, annulla ripetibile, anche dopo reload | SNW-109 | FATTA | spec «undo brings the row back…» | — |
| «Comprati oggi» con annulla | SNW-109 | FATTA | `shop.today` | — |
| Già coperti dalla dispensa (richiudibile) | SNW-017 | FATTA | `shop.covered` | — |
| Righe per corsia nell'ordine del supermercato | SNW-097 | FATTA | `Shopping.tsx` (AISLES) | — |
| Extra non alimentari (costo senza nutrienti) | SNW-018 | FATTA | spec «extras and foods added by hand…» | Ricorrenza: ASSENTE (SNW-018/302) · S |
| Aggiungere un alimento a mano | SNW-018 | FATTA | `AddToList.tsx` | — |
| Prezzo per alimento, totale e «mancano N prezzi» (mai gratis) | SNW-222, 009 | FATTA | `PriceEditor.tsx`, spec «a price can be set…» | — |
| Offline e reload | SNW-281 | FATTA | spec | — |
| Voce in navigazione e scheda in Oggi | SNW-307 | FATTA | `destinations.ts`, `today/Shopping.tsx` | voce SNW-307 obsoleta |
| Quantità e prezzo reali all'acquisto (più confezioni, parziale) | **SNW-585 (nuova)** | ASSENTE | `buyRow` usa quantità e prezzo proposti | **V0.5 · M — consigliata prima del 29/11** |
| Sostituire un prodotto in lista (dalla dispensa, con scansione; cambia anche il piano) | SNW-097, 194, 206, 207 | ASSENTE | — | Beta · M–L |
| Supermercati / negozi (campo «dove si compra», prezzi per negozio) | SNW-097, 336 | ASSENTE | deciso: nessun campo negozio in Food (SNW-293) | V1.0–V1.1 · L |
| Spesa del periodo (stima, previsto/effettuato, per negozio/alimento) | SNW-019, 218 | ASSENTE (dominio sì: `spending.ts`) | — | V1.1 · L (SNW-019 target R16) |
| Prezzi osservati / Open Prices | SNW-223 | ASSENTE | — | V1.1 · M |
| Copia/condividi la lista, modo «al supermercato» | **SNW-586 (nuova)** | ASSENTE | — | Beta · S |
| «Finisci la spesa» (chiusura con riepilogo) | SNW-109 | PARZIALE | solo «Comprati oggi» con annulla | Beta · S |
| Strategie economica/normale/premium | SNW-051 | ASSENTE | — | V1.1 · L |

**Completezza**: V0.5 ≈ 85% (priorità massima dell'utente: il flusso regge e passa i test; manca la correzione dell'acquisto reale). Beta ≈ 50%.

## 4. Alimenti (`/foods`)

| Funzione prevista | ID | Stato | Prova | Versione · taglia · note |
|---|---|---|---|---|
| Elenco con ricerca (nome, marca, barcode) e ordinamento (nome/recenti) | SNW-281 | FATTA | `FoodsPage.tsx`, `foods.spec.ts` | — |
| Crea / modifica / elimina con annulla; bozza che non si perde | SNW-027, 105 | FATTA | spec (bozza, annulla, tastiera) | — |
| Valori per 100 g/ml; sconosciuto ≠ 0 | SNW-040 | FATTA | `form.nutritionHint`; spec «without an energy value…» | — |
| Pezzo, confezione, prezzo (EUR) | SNW-009 | FATTA | `FoodForm.tsx` | Valuta fissa: SNW-306/336 |
| Corsia (con proposta AI) | SNW-014 | FATTA | `form.aisle` | — |
| Descrizione per l'AI | SNW-294 | FATTA | `Food.description` | voce obsoleta |
| Open Food Facts: ricerca per nome, barcode, anteprima, dati mancanti, errori | SNW-012, 198, 282 | FATTA | spec «imports a product…», «a mistyped barcode…» | voce SNW-282 obsoleta |
| Scansione da telefono (BarcodeDetector + zxing) | SNW-295, 331 | FATTA (da provare su dispositivo) | `capture.spec.ts`, `ScanPage.tsx` | collaudo reale: SNW-346 |
| Foto del prodotto/etichetta → AI → revisione | SNW-296 | FATTA (da provare con chiave reale) | `capture.spec.ts`; SNW-502 aperta | rischio: qualità vera non misurata |
| «Compila con AI» (campi vuoti, revisione come rotta) | SNW-292 | FATTA | `aifill.spec.ts` | prova con risposta reale: SNW-502 |
| Avviso duplicati (nome, barcode, valori) | SNW-105, 106, 320 | FATTA | `DuplicateList.tsx`; D-13/D-14 in DIFFERENTIAL | Unione guidata: SNW-337 |
| Nutri-Score e foto/miniatura (locale + cloud) | SNW-490, 350, 491 | FATTA | `food-photo.spec.ts`, `NutriScoreBadge` | voci 490/350 obsolete |
| Stima dal titolo / prezzo con AI e provenienza | SNW-197, 222 | FATTA | `aifill` (prezzo in EUR) | altre valute: SNW-504 |
| Voci in navigazione (Cibo › Alimenti) | SNW-330 | FATTA | `destinations.ts` | voce obsoleta |
| Provenienza per campo (misurato/AI) | SNW-500 | PARZIALE | solo «insieme dei valori» | Beta · M (contratto del dominio) |
| Porzione di OFF (`serving_quantity`) importata | SNW-333 | PARZIALE | mostrata, non importata (`preview.serving`) | V0.5 · S (scelta di prodotto) |
| Cache OFF persistente (solo locale) | SNW-332 | PARZIALE | `off_cache` esiste nel dato; l'app usa `withOffCache` in memoria | V0.5 · S |
| Filtri (corsia, P/C/F, in casa, da verificare, bevande) | SNW-025, 337 | ASSENTE | solo ricerca + ordine | Beta · M |
| Preferiti (stella) e «Counts as» / ruolo | SNW-027 | ASSENTE | `Food` non ha preferito né ruolo; il ruolo serve all'auto-plan (`FoodRole`) | Beta · M (modello) |
| Unione guidata dei duplicati | SNW-337 | ASSENTE | — | V1.0 · M |
| Storico prezzi, prezzi per negozio, offerte | SNW-336 | ASSENTE | — | V1.0 · L |
| Micronutrienti stimati, qualità/NOVA/additivi | SNW-096, 498 | ASSENTE | — | V1.1 · L |
| Foto: ritaglio, pulizia cloud, limite cache | SNW-541, 554, 555 | ASSENTE | — | V1.1 · S–M |

**Completezza**: V0.5 ≈ 95%, Beta ≈ 75% (la più avanti). Resta da provare con chiave AI reale e dispositivi reali.

## 5. Ricette (`/recipes`)

| Funzione prevista | ID | Stato | Prova | Versione · taglia · note |
|---|---|---|---|---|
| Elenco con ricerca | SNW-020 | FATTA | `RecipesPage.tsx` | — |
| Crea / modifica / elimina: nome, porzioni, ingredienti con quantità e unità | SNW-020, 021 | FATTA | `foods.spec.ts` «a recipe counts nutrients…» | — |
| Ingrediente a mezza/una confezione | SNW-093 | FATTA | `unitsFor` include «pack» se dichiarata | voce da chiudere |
| Totali e per porzione con copertura (mai 0 per dati mancanti) | SNW-040, 334 | FATTA | spec «a food without an energy value…»; calcolo indipendente | — |
| Costo ricetta (parziale se mancano prezzi) | SNW-020 | FATTA | `RecipeTotals.tsx` (`cost.*`) | — |
| Tempo e procedimento | SNW-020 | FATTA | `recipe.more` | — |
| Bozza e annulla dell'eliminazione | SNW-021 | FATTA | stesso spec | — |
| Ricetta nel Piano (porzioni) e consumo di ingredienti | SNW-192 | FATTA (porzioni) | `AddSheet`, `consumptionsOf` | Trascinamento = ingredienti: ASSENTE |
| Ingrediente mancante con flusso guidato senza perdere il lavoro | SNW-021 | PARZIALE | l'ingrediente si sceglie tra gli alimenti; messaggio «Prima serve un alimento» ma niente creazione al volo | Beta · M |
| Scalare la ricetta a N porzioni / a un totale in g | SNW-020, 337 | PARZIALE | le porzioni si cambiano, ma le quantità non scalano da sole | Beta · S |
| Import da foto/testo con AI e revisione | SNW-022 | ASSENTE (dominio sì: `recipeimport.ts`) | non importato in `apps/web` | Beta · L (rete + ProposalReview) |
| Import da link | SNW-169 | ASSENTE | richiede funzione server | V1.1 · L |
| Duplica ricetta / salva un pasto come ricetta | **SNW-584 (nuova)** | ASSENTE | — | Beta · M |
| Ricette nel «cosa posso cucinare» | SNW-094 | ASSENTE | — | Beta · M |
| Foto, categorie/tag, preferite | SNW-337 | ASSENTE | — | V1.0 · M |
| Report ricette più usate | SNW-073 | ASSENTE | — | Beta · M (R16) |
| Istruzioni passo-passo / timer | SNW-020 | PARZIALE | un solo campo testo | V1.1 · M |
| Resa di cottura (crudo/cotto) | **SNW-588 (nuova)** | ASSENTE | — | V1.1 · M (serve la scienza) |

**Completezza**: V0.5 ≈ 85% (ingredienti, porzioni, totali: fatti), Beta ≈ 45%.

## 6. Check-in (`/checkin`)

| Funzione prevista | ID | Stato | Prova | Versione · taglia · note |
|---|---|---|---|---|
| Peso del giorno in un tocco, precompilato con l'ultima pesata | SNW-231 | FATTA | `checkin-progress.spec.ts`; `checkin.prefilled` | — |
| Grasso corporeo e nota (facoltativi) | SNW-072 | FATTA | `Checkin.tsx` | — |
| Selettore del giorno, modifica di giorni passati | SNW-072 | FATTA | campo «Giorno», non nel futuro | — |
| Correggi / elimina / annulla, con provenienza (digitato, bilancia, intervals.icu) | SNW-072, 202 | FATTA | spec «a weigh-in can be corrected…» | — |
| Bozza non persa, Invio salva | SNW-231 | FATTA | spec «the form is kept as a draft…» | — |
| Storico e «tutte le pesate» | SNW-072 | FATTA | `checkin.history*` | — |
| Peso da intervals.icu: indicato e con precedenza al digitato | SNW-202, 209 | FATTA | `checkin.intervalsHint` | peso e grasso «automatici» in piccolo: PARZIALE per il grasso (SNW-203 non importa il grasso) |
| Offline e reload | SNW-281 | FATTA | spec «works offline…» | — |
| Trend, media 7 giorni, variazione settimanale (Progress) | SNW-143, 144 | PARZIALE | `Progress.tsx` ha peso e alimentazione; **BMI, bilancio settimanale kcal, obiettivi con anello (SNW-315), foto di progresso: ASSENTI** | V0.5 → SNW-315 · M; BMI/bilancio · S |
| Energia: RMR, TDEE osservato, obiettivo, «Come è calcolato» | SNW-029, 184 | FATTA (base) | `Energy.tsx`, `Energy.test.tsx` | Calibrazione v2/NEAT dai passi/EAT da intervals.icu: ASSENTI (SNW-090, 179, 174) · L |
| Avviso «check-in non fatto» e «Salta oggi»; promemoria opzionale | SNW-102 | ASSENTE | la scheda in Oggi invita a registrare il peso | V0.5 · S (senza notifiche) |
| Pesarsi con la bilancia (S400) e dati grezzi | SNW-200, 215, 225 | ASSENTE (dominio sì: `s400.ts`) | — | Beta · L (BLE) |
| Passi, FC a riposo, HRV, sonno, acqua | **SNW-583 (nuova)**, SNW-083 | ASSENTE (dominio sì: `wellness.ts`) | — | Beta · M |
| Misure corporee / composizione / massa magra | SNW-161 | ASSENTE (dominio sì: `bodymeasure.ts`) | — | Beta · M |
| Integratori nel Check-in | SNW-091, 125 | ASSENTE | — | V1.1 · L |
| Foto di progresso | SNW-145 | ASSENTE | — | Beta · M–L |
| Peso stimato nei buchi | SNW-167 | ASSENTE | — | V1.4 |
| Registrare i pasti fuori piano (kcal del giorno) | **SNW-581 (nuova)** | ASSENTE | vedi Piano pasti | V0.5 · M |
| Limiti del Piano ≠ target di Energia | **SNW-580 (nuova)** | PARZIALE | due fonti di verità sui kcal | V0.5 · S–M |

**Completezza**: V0.5 ≈ 75% (peso, trend, Energia di base: fatti; mancano obiettivi, «salta oggi», fuori piano). Beta ≈ 35% (bilancia, benessere, composizione, foto, calibrazione completa).

---

## Voci di backlog obsoleti (già fatte, ancora aperte)
Verificate nel codice e/o nei test: **SNW-282, 283** (OFF e intervals.icu hanno schermate: `foods/off`, `icu/`, spec `icu.spec.ts`), **292, 294, 295** (AI fill, descrizione, scansione/foto), **307** (Dispensa e Spesa in navigazione), **330, 376** (Alimenti/Ricette/Piano nella destinazione Cibo: `shell/destinations.ts`), **331** (scanner collegato al form), **350, 490** (foto prodotto e Nutri-Score), **364** (Oggi mostra i dati del giorno: `today.spec.ts`), **368** (scambi con annulla), **460** (il mangiato esce dalla dispensa: `chain.spec.ts`). Altre sono **parzialmente** fatte e da riscrivere più strette: SNW-016 (finestre), SNW-010 (ordine/filtri), SNW-190 (blocco solo lato dominio), SNW-333 e 332 (OFF). Nuova voce di igiene: **SNW-587** (aggiungere una colonna di stato al CSV).

## Funzioni senza voce in backlog (aggiunte)
| ID | Cosa | Area | Versione |
|---|---|---|---|
| SNW-580 | Limiti del Piano e target di Energia: un'unica fonte | Piano/Check-in | V0.5 |
| SNW-581 | Registrare cosa si mangia fuori piano (alimento o kcal libere) | Piano/Check-in | V0.5 |
| SNW-582 | «Mangiato» con quantità effettiva diversa dal piano | Piano | Beta |
| SNW-583 | Check-in: passi, FC a riposo, HRV, sonno, acqua | Check-in | Beta |
| SNW-584 | Duplica ricetta; salva un pasto come ricetta | Ricette | Beta |
| SNW-585 | Spesa: quantità e prezzo reali all'acquisto | Spesa | V0.5 |
| SNW-586 | Spesa: condividi/copia la lista, modo «al supermercato» | Spesa | Beta |
| SNW-587 | Igiene del backlog: colonna di stato | Tutte | V0.5 |
| SNW-588 | Resa di cottura (crudo/cotto) | Alimenti/Piano | V1.1 |

## I 10 buchi più importanti (per l'uso reale fino al 29/11)
1. **Fuori piano**: nessun modo di registrare un pasto non pianificato né kcal libere (SNW-581, 137): il «conteggio kcal» e Progress sono falsi appena si mangia diverso dal piano.
2. **Acquisto reale** (SNW-585): quantità e prezzo pagati non si correggono alla spunta, quindi dispensa e spesa osservata divergono dalla realtà.
3. **Copia/incolla di un pasto** e, in settimana, **modelli di settimana** (SNW-193, 187): senza, ripetere la settimana tipo è lento.
4. **Auto-plan** (SNW-104, 188): il motore c'è (dominio testato), manca l'interfaccia; è il vantaggio principale sul piano a mano.
5. **Costo del pasto/giorno/settimana** (SNW-217): il costo oggi si vede solo in Spesa e Ricette.
6. **Sostituire un prodotto in lista** o usare una scorta (SNW-194, 206): frequente al supermercato.
7. **Limiti e obiettivo di Energia scritti due volte** (SNW-580).
8. **Check-in povero**: solo peso (nessun «salta oggi», nessuna bilancia, nessun benessere) e Progress senza obiettivi/BMI/bilancio (SNW-102, 315, 144, 583).
9. **Dispensa senza «Ho usato», ordine e filtri, previsione «finisce il…»** (SNW-308, 010, 011).
10. **Sicurezza del dato in uso reale**: nessun collaudo di 7 giorni né prova su Pixel/iPad (SNW-346, 284 è automatico ma `docs/ACCEPTANCE.md` richiede l'uso vero) e AI mai provata con chiave reale (SNW-502).

## Ordine di lavoro proposto (oggi 4/11; gara 29/11; ~25 giorni)
Principio: l'uso quotidiano per la gara richiede Piano pasti, Dispensa/Spesa, Check-in e Oggi. Il collaudo di 7 giorni deve **cominciare entro il 12/11** per chiudersi prima del 22/11 con margine di correzione.

| Quando | Cosa | Taglia |
|---|---|---|
| 4–8/11 (settimana 1) | SNW-581 (fuori piano) + SNW-137 (sgarro a kcal) + SNW-580 (limiti = target Energia) | M + M + S |
| 4–8/11 | SNW-585 (acquisto reale) + SNW-308 («Ho usato») + SNW-010 (ordine/filtri dispensa) | M + S + S |
| 9–12/11 | SNW-193/371 (copia/incolla pasto) + SNW-102 («salta oggi») + SNW-315 (obiettivi e BMI/bilancio in Progress) | M + S + M |
| **Da 12/11** | **Inizio del collaudo di 7 giorni sul Pixel/PC** con dati veri (backup Engine importato); SNW-346 (scanner reale) e SNW-502 (AI con chiave reale) | — |
| 13–19/11 | Correzioni dal collaudo; SNW-187 (modelli di settimana), SNW-217 (costi in Piano), SNW-210 (sforamento evidenziato) | M + M + S |
| 20–26/11 | Solo bug e rifiniture dell'uso reale; eventualmente auto-plan UI (SNW-104/188, L) **solo se il collaudo è pulito**; nessuna funzione nuova negli ultimi 3 giorni | L |
| Dopo il 29/11 | Beta: sostituzione prodotto (194/206), spesa del periodo (019/218), libreria laterale (192), ricette da foto (022), bilancia S400 (200/215), benessere nel Check-in (583), filtri/preferiti Alimenti (025/027), previsioni (011), scadenze (300) | L–XL |

Rischi principali: (a) il volume totale (≈14 voci M/L prima del 26/11) supera ciò che si può fare e collaudare in 3 settimane: se non regge, si taglia dal fondo (modelli, costi), **non** il collaudo; (b) la schermata di fuori-piano tocca il contratto `MealLogEntry` (ref a cibo/ricetta) e va decisa con la principale; (c) le percentuali di completezza sono del perimetro *funzionale*: nessuna area è stata provata a mano per 7 giorni su dispositivi reali.
