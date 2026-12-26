# SCIENTIFIC_METHODS — metodi, formule e fonti

Stato: **R-SCI, prima passata completata (27/10/2026)**: registro compilato per energia (RMR, TEF, NEAT, EAT, TDEE e calibrazione), composizione corporea, proteine, zone, velocità critica e previsione gara. Restano in sospeso carboidrati giornalieri, e1RM e previsione della maratona (vedi «Non adottate / in sospeso»). Nessuna formula è ancora **attiva**: si attiva con la milestone che la usa (R9, R10, R14), con il test a due vie nel codice. **Aggiornamento 11/11/2026:** attivo il TDEE fattoriale (SCI-EN-03, 04, 05, 06 fattoriale e la nuova SCI-EN-07 per la corsa); la tabella MET per codice resta non leggibile (vedi SCI-EN-04). **Aggiornamento 17/11/2026:** composizione corporea dalla bilancia S400 come stima di riferimento (SCI-BC-03, SCI-BC-04, spente di default); forma H²/R di SCI-BC-01 confermata (vedi sotto). **Aggiornamento 12/11/2026:** `pacompendium.com` raggiungibile (permesso dell'utente): importati 35 codici del Compendium 2024 (forza, calisthenics, bici, nuoto, cammino, escursione, canottaggio), attivi nel fattoriale (SCI-EN-04, «Tabella del Compendium»).

## Mandato (utente, 27/10/2026)
Le formule le sceglie l'AI, dai **gold standard** indicizzati su PubMed o accreditati (meta-analisi e revisioni sistematiche, consensus statement, linee guida, RCT, metodi di riferimento come calorimetria indiretta, acqua doppiamente marcata, DXA/multicompartimentale, *Compendium of Physical Activities*). Anche le formule del vecchio Engine si rivalutano da zero: "sempre fatte meglio e più accurate possibile". Profilo di riferimento: uomo adulto, atleta ibrido.

## Processo
1. Per ogni grandezza (BMR/RMR, TEF, NEAT, EAT/MET, TDEE e calibrazione su peso, composizione corporea, macro, zone di allenamento, previsione gara, 1RM) si cercano le fonti migliori e si sceglie **il modello più semplice con evidenza migliore**; un modello complesso solo se la superiorità è dimostrata.
2. Ogni scelta entra nel registro con: **equazione, coefficienti, unità, DOI/PMID, popolazione di riferimento, errore noto, limiti, alternative scartate e perché**, e lo **stato di verifica**:
   - **P** letta sul testo primario · **A** letta solo l'abstract · **S** solo fonte secondaria (non basta per entrare).
3. Una formula la cui sorgente non è leggibile almeno nell'abstract **non entra**.
4. **Test numerico indipendente**: due strade di calcolo (forma diretta e `Fraction`/calcolo a mano nelle spec), tolleranza 1e-9; casi limite e rifiuto degli input fuori range (es. altezza in metri).
5. **Versione** e data di attivazione (lo storico non cambia retroattivamente), **interruttore** di rollback, `Provenance` sulla grandezza, schermata "Come è calcolato".
6. **Rendiconto a ogni release:** quali numeri dell'utente cambiano, con prima e dopo.
7. **Evidenza debole o contestata:** si dichiara e non si sceglie in silenzio. Non si promette precisione non dimostrata: la correttezza matematica di un calcolo non garantisce l'accuratezza fisiologica della previsione.
8. Distinguere sempre **misurato**, **derivato**, **stimato**; non inventare metriche non ricavabili dai sensori (es. angolo di fase senza reattanza).

## Accesso alle fonti (verificato il 27/10/2026)
Raggiungibili dalla sessione AI: E-utilities di PubMed (abstract e metadati), registro npm. Aggiornamento 27/10 (sessione R-SCI): da questa sessione l'accesso HTTP diretto a NCBI è bloccato dal proxy; abstract e testi integrali PMC si leggono tramite il connettore PubMed. I testi integrali degli editori spesso non lo sono (paywall/403): la lettura sul testo primario è l'eccezione e va dichiarata.

## Agenda di R-SCI (ordine)
| # | Grandezza | Domande da chiudere |
|---|---|---|
| 1 | BMR/RMR | Equazione predittiva migliore per un uomo atleta adulto (confronto Mifflin–St Jeor, Cunningham/ten Haaf, De Lorenzo, Harris–Benedict originale); uso della massa magra misurata |
| 2 | TEF | Valore e dipendenza dai macro |
| 3 | NEAT | Stima dai passi vs predefinito; fonti del costo del passo |
| 4 | EAT | MET dal Compendium (aggiornamento più recente) con correzione "netto/lordo"; kcal da dispositivo vs da FC; limiti dei dispositivi da polso |
| 5 | TDEE e calibrazione | Modello dinamico del bilancio energetico (famiglia Hall) vs regressione su peso e introito; finestra, incertezza, qualità dei dati |
| 6 | Composizione corporea (BIA S400) | Equazione per atleti, popolazione, errore, taratura senza DXA; protocollo di misura |
| 7 | Macro e proteine | Intervalli per atleti di endurance e forza; periodizzazione dei carboidrati (V1.1) |
| 8 | Zone di corsa | Modello (soglia/FC/passo) e previsione gara (VDOT/Riegel: **rimossa 24/12/2026**, resta solo il modello di zone) con incertezza |
| 9 | 1RM e massimali | Equazioni per ripetizioni, calisthenics con zavorra |
| 10 | Score di sforzo/recupero (V1.4) | Solo se validati |

## Candidati del vecchio progetto: esito della rilettura (R-SCI, 27/10/2026)
| Candidato | PMID | Esito |
|---|---|---|
| Matias 2021 (FFM da BIA, atleti, 4C) | 32770535 | **Adottato come sperimentale** (SCI-BC-01), spento di default; dal 17/11/2026 parte di SCI-BC-04 |
| Campa 2022 (validazione esterna) | 35810579 | Letto (A): conferma l'equazione per atleti contro DXA in uomini allenati alla forza |
| Nickerson 2019; Nana 2022; Oliver 2026 (SR) | 30789577; 35094958; 41718193 | Letti (A): limiti individuali ampi → confidenza «bassa», uso per tendenze |
| Jebb 2000 | 10743490 | Non riletto in questa passata: non serve a nessuna formula adottata |
| Bennett 2024 | 39047869 | Letto **(P, testo integrale PMC13660997, 17/11/2026)**: differenze tra dispositivi fino a 8,8 kg di FFM con le stesse equazioni; conferma la forma H²/R di Matias |
| Campa 2024 (SR, equazioni «high-standard») | 38812005 | Letto (P, PMC11137940): 106 equazioni con riferimento multicompartimentale, **nessuna per il piede-piede** (SCI-BC-04) |
| Deurenberg 1991 | 2010255 | Letto (A): **adottato** come equazione di confronto (SCI-BC-03) |
| Kyle 2001; Sun 2003; Jebb 2000; Bousbiat 2011 / Jaffrin 2014 | 11312069; 12540391; 10743490; 21915720 / 24918180 | Letti (A), **non adottati**: vedi «Alternative scartate» di SCI-BC-04 |
| Slinde 2001; Saunders 1998; Androutsos 2015 | 11566645; 9624647; 25158295 | Letti (A): base del protocollo di misura (SCI-BC-02) |
| Ludlow & Weyand 2017 (costo del passo) | 28729390 | Letto (A), **non adottato**: l'equazione non è nell'abstract e il testo non è raggiungibile |
| Shcherbina 2017 (kcal da polso) | 28538708 | Letto (A): nessun dispositivo sotto il 20% di errore sulle kcal (SCI-EN-04) |

## Registro delle formule adottate

Convenzioni: unità SI salvo dove indicato; kcal = kJ / 4,184. **Stato**: P = testo primario letto · A = solo abstract · S = solo secondaria. **Versione** `v1` per tutte; **data di attivazione** = data della release che le usa (nessuna è attiva oggi). Ogni voce ha un **interruttore** e la grandezza porta la `Provenance` indicata. I **vettori di prova** usano un profilo sintetico (uomo, 30 anni, 178 cm, 72 kg) e sono stati calcolati con due strade (virgola mobile e frazioni esatte, scarto < 1e-9); diventano test del dominio in R9/R10/R14.

Accesso alle fonti in questa passata: connettore PubMed (abstract e testi integrali PMC). L'accesso diretto a NCBI e agli editori dalla sessione è bloccato (403); dove un'equazione compare solo in figure o supplementi non leggibili, la formula **non entra**.

### Energia

#### SCI-EN-01 — Dispendio a riposo (RMR), equazione su peso
- **Equazione (ten Haaf & Weijs 2014, versione su peso):** `RMR [kJ/d] = 49,940·W + 2459,053·H − 34,014·A + 799,257·S + 122,502`; poi `RMR [kcal/d] = RMR[kJ/d] / 4,184`.
- **Unità:** W massa in kg; H statura in **metri**; A età in anni; S = 1 maschio, 0 femmina.
- **Fonte:** ten Haaf T, Weijs PJM. *PLoS One* 2014;9:e108460. PMID 25275434 · [10.1371/journal.pone.0108460](https://doi.org/10.1371/journal.pone.0108460). Conferma indipendente: O'Neill JER et al., revisione sistematica e meta-analisi, *Sports Med* 2023;53:2373–98. PMID 37632665 · [10.1007/s40279-023-01896-z](https://doi.org/10.1007/s40279-023-01896-z).
- **Popolazione:** 90 atleti amatoriali olandesi (53 M), 18–35 anni, 9,1 ± 5,0 h/settimana; RMR da calorimetria indiretta (cappa ventilata), composizione da pletismografia.
- **Errore:** nello studio originale l'83% dei maschi è entro ±10%; nella meta-analisi (29 studi, 1430 atleti) è l'equazione più precisa: **80,2% entro ±10%** contro il 40,7–63,7% delle altre, ed è l'unica senza eterogeneità significativa (I² = 0%).
- **Limiti:** derivata in 18–35 anni: fuori da questa fascia è un'estrapolazione e va segnalata. Bias proporzionale negativo (sottostima gli RMR più alti). Non è stata cross-validata nello studio originale: la validazione viene dalla meta-analisi.
- **Alternative scartate:**
  - Mifflin–St Jeor, Harris–Benedict, Owen, FAO/WHO/UNU e Schofield: meno del 50% di accuratezza negli atleti (ten Haaf). Mifflin sbaglia sistematicamente nella meta-analisi.
  - De Lorenzo: derivata su atleti che si allenano ≥ 3 h al giorno, meno accurata.
  - Cunningham 1980/1991: accurata ma richiede la massa magra misurata (vedi SCI-EN-02).
- **Stato:** **P** sul testo PMC, ma l'equazione nel testo estratto è un'immagine: i coefficienti vengono dall'abstract, che li riporta per intero. Meta-analisi: A.
- **Provenance:** `derived` (stima predittiva).
- **Vettore:** M, 72 kg, 1,78 m, 30 a → 7874,13334 kJ/d = **1881,963 kcal/d**.
- **Attivazione (dichiarata il 26/12/2026, SNW-313):** v1 usata da Energy (`restingEnergy`, `apps/web/src/features/progress/energy.ts`) dal **28/10/2026**, prima release che la mostra. **Interruttore: non c'è ancora** per questa voce né per la calibrazione osservata (SCI-EN-06): l'interruttore per le stime energetiche in Impostazioni resta una decisione di prodotto aperta (SNW-313), quindi non è stato costruito. **Prima/dopo:** nessun numero cambia con questa dichiarazione.

#### SCI-EN-02 — RMR da massa magra misurata (alternativa)
- **Equazione (ten Haaf & Weijs 2014, versione FFM):** `RMR [kJ/d] = 95,272·FFM + 2026,161`, con FFM in kg.
- **Quando si usa:** solo se la FFM viene da un metodo di riferimento (DXA, pletismografia, 4C) inserito dall'utente. La FFM stimata dalla bilancia S400 **non** la attiva (SCI-BC-01 ha confidenza bassa).
- **Fonte, popolazione, stato:** come SCI-EN-01 (abstract). RMSE 0,62 MJ/d nei maschi, il più basso dello studio.
- **Alternativa scartata:** Cunningham 1980, `RMR [kcal/d] = 500 + 22·LBM` (PMID 7435418 · [10.1093/ajcn/33.11.2372](https://doi.org/10.1093/ajcn/33.11.2372), A). È equivalente in accuratezza nello studio di ten Haaf; si preferisce un'unica famiglia di equazioni.
- **Vettore:** FFM 61 kg → **1873,268 kcal/d** (Cunningham per confronto: 1842 kcal/d).

#### SCI-EN-03 — Effetto termico del cibo (TEF)
- **Equazione:** `TEF [kcal/d] = 0,10 · EI`, dove EI è l'energia **registrata** del giorno. Se il giorno non è registrato: `0,10 · TDEE` (equivalente in bilancio energetico).
- **Fonte:** Westerterp KR. Diet induced thermogenesis. *Nutr Metab (Lond)* 2004;1:5. PMID 15507147 · [10.1186/1743-7075-1-5](https://doi.org/10.1186/1743-7075-1-5).
- **Popolazione:** revisione di studi in adulti normopeso; calorimetria (cappa e camera respiratoria).
- **Errore:** con dieta mista il TEF è il 5–15% del dispendio giornaliero; il valore centrale è il 10%. La variabilità intra-individuale è del 6–30% (cappa) e del 43–48% (camera).
- **Limiti:** è più alto con diete ricche di proteine e alcol e più basso con molti grassi. La pendenza osservata è di +0,22 ± 0,42% di TEF per ogni punto percentuale di proteine: è un dato debole, quindi **non** si applica una correzione per i macro.
- **Alternativa scartata:** coefficienti per macronutriente (grassi 0–3%, carboidrati 5–10%, proteine 20–30%, alcol 10–30%). Nella revisione sono citati da altre fonti, cioè secondari (S), e sono intervalli, non valori.
- **Stato:** **P** (testo PMC).
- **Provenance:** `estimated`.
- **Vettore:** EI 2800 kcal → **280 kcal**.

#### SCI-EN-04 — Dispendio da esercizio (EAT) con i MET
- **Equazioni:**
  - lordo `EAT_lordo [kcal] = MET · W · t`, con t in ore e 1 MET ≈ 1,0 kcal·kg⁻¹·h⁻¹ (3,5 mL O₂·kg⁻¹·min⁻¹);
  - **netto** `EAT_netto = EAT_lordo − (RMR/24)·t`.
- **Perché il netto:** nel TDEE l'RMR della stessa ora è già contato una volta. Si sottrae l'RMR **individuale** (SCI-EN-01), non 1 MET standard. È la correzione raccomandata nella discussione del Compendium.
- **Fonte:** Herrmann SD et al. 2024 Adult Compendium of Physical Activities. *J Sport Health Sci* 2024;13:6–12. PMID 38242596 · [10.1016/j.jshs.2023.10.010](https://doi.org/10.1016/j.jshs.2023.10.010). Tabella dei valori MET: pacompendium.com (letta il 12/11/2026, vedi «Tabella del Compendium»). Riferimento: Ainsworth BE et al. 2011 Compendium (PMID 21681120), i cui valori per codice si leggono nella guida delle versioni del sito.
- **Popolazione:** adulti 19–59 anni; 1114 attività, l'82% con MET misurati in calorimetria.
- **Errore:** il Compendium dichiara che i MET standard «non riflettono il dispendio individuale preciso» (Herrmann 2024, §4.3, testo PMC: è «un punto di partenza»; esempio citato: +8–15% di dispendio in donne con obesità a parità di velocità). **Il Compendium non dà un errore numerico per codice**: Sinew non ne inventa uno. Quando lo sforzo non è noto mostra l'intervallo tra il codice più leggero e il più intenso della stessa attività (vedi sotto); quando il codice viene dalla velocità, nessuna banda numerica e confidenza `low`. I valori sono arrotondati dal Compendium a ,0/,3/,5/,8. La calibrazione (SCI-EN-06) corregge il bias medio.
- **Limiti:**
  - la tabella delle attività (codice → MET) è **importata dal sito** (12/11/2026, 35 codici; 11/11/2026 il sito non era raggiungibile e nessun MET per codice entrava). Solo i codici necessari agli sport di Sinew; gli altri restano sul sito (backlog SNW-1093 per altri sport);
  - per la corsa con distanza nota si usa SCI-EN-07 (costo per metro, con il MET equivalente per velocità) al posto del codice per velocità;
  - le kcal del dispositivo (polso) **non** sono il default: Shcherbina 2017 ([10.3390/jpm7020003](https://doi.org/10.3390/jpm7020003), PMID 28538708, A) non trova nessun dispositivo da polso sotto il 20% di errore sulle kcal. Per la corsa si mostrano affiancate come `estimated` (dispositivo), con banda ±20%, senza sommarle.
- **Ramo «dispositivo» (attivo dall'11/11/2026, v1):** per una sessione che **non ha** una stima verificata (corsa fuori dal modello SCI-EN-07, forza, calisthenics, bici, nuoto…) si usano le kcal dell'orologio lette da intervals.icu: `EAT_netto = kcal_dispositivo − (RMR/1440)·t_min`, banda ±20% (limite inferiore dell'errore di Shcherbina), provenienza `estimated`. **Assunzione dichiarata:** le kcal del dispositivo sono trattate come **lorde** (riposo compreso); se un servizio le desse già nette, l'EAT sarebbe sottostimato di (RMR/1440)·t (~78 kcal/h per il profilo di riferimento). Senza kcal la sessione **non si conta** e si dice («senza stima»): il fattoriale di quel giorno è un minimo.
- **Tabella del Compendium (attiva dal 12/11/2026, v1 della trascrizione, interruttore `FACTORIAL_SWITCHES.compendium`):**
  - **Lettura:** pagine per categoria di pacompendium.com (*bicycling*, *conditioning-exercise*, *walking*, *water-activities*, *running* per il confronto), PDF ufficiale `1_2024-adult-compendium_1_2024.pdf` e guida delle versioni `4_2024_adult-compendium-tracking-guide-1-2024.pdf` (valori 1993/2000/2011/2024). Ogni riga è stata confrontata in automatico sulle tre letture: **35 su 35 concordi su codice e MET**. Due note: la descrizione di 17220 dice «7.1 km/h» sul sito e «7.0 km/h» nel PDF e nella guida (si tiene il PDF); 17231 dice «(8.8 to 8.9 km/h)» per 5,0–5,5 mph, testo della fonte trascritto com'è (le fasce usano le mph). Il colore rosso del sito («Specific Activity Codes in red are estimated MET values») segna i valori **stimati**: tra i 35 solo 01050.
  - **Codice:** `packages/science/src/compendium-2024.ts`, schema Zod (codice a 5 cifre, MET > 0, codici unici, regole che nominano solo codici presenti, fasce crescenti); se lo schema fallisce il ramo si spegne con il motivo (`source_invalid`), mai un valore indovinato. Nessun valore è a memoria o interpolato.
  - **Valori importati** (stato **P**: testo primario della fonte; MET 2011 dalla guida delle versioni, solo come riferimento):

| Codice | Descrizione (testo del Compendium) | MET 2024 | MET 2011 | Valore |
|---|---|---|---|---|
| 01010 | Bicycling, <10 mph, leisure, to work or for pleasure (Taylor Code 115) | 4,0 | 4,0 | misurato |
| 01015 | Bicycling, self-selected easy pace | 4,3 | 7,5 | misurato |
| 01016 | Bicycling, self-selected moderate pace | 7,0 | — (nuovo) | misurato |
| 01017 | Bicycling, self-selected vigorous pace | 9,0 | — (nuovo) | misurato |
| 01020 | Bicycling, 10-11.9 mph, leisure, slow, light effort | 6,8 | 6,8 | misurato |
| 01030 | Bicycling, 12-13.9 mph, leisure, moderate effort | 8,0 | 8,0 | misurato |
| 01040 | Bicycling, 14-15.9 mph, racing or leisure, fast, vigorous effort | 10,0 | 10,0 | misurato |
| 01050 | Bicycling, 16-19 mph, racing/not drafting or >19 mph drafting, very fast, racing general | 12,0 | 12,0 | stimato dal Compendium |
| 01060 | Bicycling, >20 mph, racing, not drafting | 16,8 | 15,8 | misurato |
| 02020 | Calisthenics (e.g., pushups, sit ups, pull-ups, jumping jacks, burpees, battling ropes), vigorous effort | 7,5 | 8,0 | misurato |
| 02022 | Calisthenics (e.g., pushups, sit ups, pull-ups, lunges), moderate effort | 3,8 | 3,8 | misurato |
| 02024 | Calisthenics (e.g., curl ups, abdominal crunches, plank), light effort | 2,8 | 2,8 | misurato |
| 02050 | Resistance (weight lifting – free weight, nautilus or universal-type), power lifting or body building, vigorous effort (Taylor Code 210) | 6,0 | 6,0 | misurato |
| 02054 | Resistance (weight) training, multiple exercises, 8-15 reps at varied resistance | 3,5 | 3,5 | misurato |
| 02070 | Rowing, stationary ergometer, general, vigorous effort | 7,3 | 6,0 | misurato |
| 02071 | Rowing, stationary ergometer, general, <100 watts, moderate effort | 5,0 | 4,8 | misurato |
| 02073 | Rowing, stationary, 150 to 199 watts, vigorous effort | 11,0 | 8,5 | misurato |
| 17012 | Backpacking, hiking with a daypack, organized walking with daypack | 7,8 | 7,8 | misurato |
| 17080 | Hiking, cross country (Taylor Code 040) | 6,0 | 6,0 | misurato |
| 17081 | Hiking slowly or ambling through fields and hillsides, no load | 3,8 | — (nuovo) | misurato |
| 17151 | Walking, less than 2.0 mph, level, strolling, very slow | 2,3 | 2,0 | misurato |
| 17152 | Walking, 2.0 to 2.4 mph, level, slow pace, firm surface | 2,8 | 2,8 | misurato |
| 17170 | Walking, 2.5 mph, firm, level surface | 3,0 | 3,0 | misurato |
| 17190 | Walking, 2.8 to 3.4 mph, level, moderate pace, firm surface | 3,8 | 3,5 | misurato |
| 17200 | Walking, 3.5 to 3.9 mph, level, brisk, firm surface, walking for exercise | 4,8 | 4,3 | misurato |
| 17220 | Walking, 4.0 to 4.4 mph (6.4 to 7.0 km/h), level, firm surface, very brisk pace | 5,5 | 5,0 | misurato |
| 17230 | Walking, 4.5 to 4.9 mph, level, firm surface, very, very brisk | 7,0 | 7,0 | misurato |
| 17231 | Walking, 5.0 to 5.5 mph (8.8 to 8.9 km/h), level, firm surface | 8,5 | 8,3 | misurato |
| 17255 | Walking, self-selected speed, indoor track or outdoors, firm surface | 4,0 | — (nuovo) | misurato |
| 18230 | Swimming laps, freestyle, fast, vigorous effort | 9,8 | 9,8 | misurato |
| 18240 | Swimming laps, freestyle, slow, recreational | 5,8 | 5,8 | misurato |
| 18280 | Swimming, crawl, fast speed, ~75 yards/minute, vigorous effort | 10,5 | 10,0 | misurato |
| 18290 | Swimming, crawl, medium speed, ~50 yards/minute, vigorous effort | 8,0 | 8,3 | misurato |
| 18292 | Swimming, crawl, slow speed, 30-45 yards/minute, moderate effort | 5,8 | — (nuovo) | misurato |
| 18294 | Swimming, crawl, elite swimmers, competition, >90 yards/minute | 14,5 | — (nuovo) | misurato |

  - **Scelta del codice per sessione (scelte ingegneristiche dichiarate, non dalla fonte):**
    - **bici** con distanza: fasce di velocità media in mph, l'inizio di ogni fascia incluso, l'estremo alto della fascia precedente arrotondato al numero intero (es. 11,9 → 12): <10 → 01010; 10 → 01020; 12 → 01030; 14 → 01040; 16 → 01050 (anche 19–20 mph, che il testo assegna a «>19 mph drafting»); ≥20 → 01060; ≥30 mph (48 km/h di media) nessun codice (errore del GPS o scia: non si conta). Senza distanza: 01016 «self-selected moderate» (7,0), intervallo 01015–01017 (4,3–9,0). Mountain bike, gravel e rulli virtuali passano dalle stesse fasce: in salita fuoristrada la stima è bassa (il codice 01003 «mountain, uphill» vale 14,0);
    - **cammino** con distanza: fasce in mph da 17151 (<2,0) a 17231 (5,0–5,5), con 2,5–2,8 su 17170 («2.5 mph»); ≥5,5 mph nessun codice di cammino (non si conta e i passi restano nella NEAT). Senza distanza: 17255 «self-selected speed» (4,0), intervallo 17152–17220 (2,8–5,5);
    - **nuoto** con distanza: si assume lo **stile libero** (lo stile non arriva da intervals.icu), velocità in yard/min (1 yd = 0,9144 m) sul tempo registrato, pause comprese: <30 → 18240 «laps, freestyle, slow»; 30 → 18292 (30–45); 47,5 → 18290 (~50); 62,5 → 18280 (~75); 90 → 18294 (>90, élite); ≥120 nessun codice. Le soglie 47,5 e 62,5 sono i punti medi tra i valori «~» del Compendium. Senza distanza: 18240 (5,8), intervallo 18240–18230 (5,8–9,8): non c'è un codice «moderato» a vasche, si tiene il più basso;
    - **forza** (intervals.icu `WeightTraining`, che porta anche la calisthenics): 02054 «multiple exercises, 8-15 reps at varied resistance» (3,5), intervallo 02054–02050 (3,5–6,0, «vigorous»). Il valore copre la durata registrata con le pause tra le serie, come nelle misure del Compendium per seduta;
    - **calisthenics**: 02022 «moderate effort» (3,8), intervallo 02024–02020 (2,8–7,5);
    - **escursione**: 17080 «hiking, cross country» (6,0), intervallo 17081–17012 (3,8–7,8); il dislivello non sceglie il codice (backlog SNW-1094);
    - **canottaggio**: 02070 «stationary ergometer, general» (7,3), intervallo 02071–02073 (5,0–11,0); in barca vale come stima dell'ergometro;
    - **corsa**: mai dalla tabella. Resta SCI-EN-07 (vedi lì il confronto con i codici 12xxx).
  - **Ordine per sessione (una sessione, un valore; «più individuale» batte «più generico»):** corsa con distanza nel modello → SCI-EN-07; altrimenti kcal dell'orologio (FC o potenza della persona, ±20%); altrimenti il codice del Compendium dello sport; altrimenti non si conta. La sessione contata a piedi (cammino, escursione) toglie 100 passi/min dalla NEAT (SCI-EN-05); bici, nuoto, forza, canottaggio non tolgono passi.
  - **Incertezza mostrata:** senza velocità, l'EAT netto porta l'intervallo `[MET_leggero, MET_intenso] · W · t − (RMR/24)·t`; nella scheda «Fabbisogno fattoriale» compare come intervallo dell'esercizio medio («lo sforzo non è registrato…»), con il codice usato («Compendium 2024, codice 02054 (3,5 MET)»), la nota «medie di popolazione, errore individuale ampio» e «recupero escluso».
  - **Sessioni live di Sinew (SNW-1090, 26/12/2026):** la `WorkoutSession` porta lo sport dell'allenamento pianificato da cui parte (assente per uno script scritto a mano e per le sedute salvate prima di questa versione). Con uno sport che la tabella conosce prende il codice di quello sport (forza → 02054, calisthenics → 02022…) per il **tempo attivo** (le pause non sono allenamento); senza sport, o con uno sport fuori tabella, resta «non contata». Una sessione coperta almeno a metà da un'attività registrata non si conta di nuovo. **Prima/dopo** (72 kg, RMR 1881,963): una seduta di forza di 30 min, prima non contata (0 kcal), ora +86,79 kcal nette (3,5·72·0,5 − RMR/24·0,5) nel giorno, +43,4 kcal/giorno sulla media di due giorni; la NEAT non cambia (la forza non toglie passi). Vettore e confronto in `features/progress/factorial.test.ts`.
  - **Non coperti:** sforzo dichiarato per forza e calisthenics (SNW-1091), potenza della bici/remoergometro per scegliere i codici in watt (SNW-1092), altri sport (SNW-1093).
- **Una sessione, un valore:** le registrazioni della stessa seduta da più fonti si fondono prima (`oneSourcePerSession`, priorità manuale › orologio › app › intervals.icu); le sessioni live di Sinew coperte per almeno metà da un'attività registrata non si contano di nuovo.
- **Recupero (EPOC): nessuna correzione.** LaForgia 2006 (PMID 17101527 · [10.1080/02640410600552064](https://doi.org/10.1080/02640410600552064), A): anche dopo sforzi che prolungano l'EPOC, questo vale solo il **6–15%** del costo netto dell'esercizio; per la forza la relazione «resta poco chiara». Evidenza **debole e eterogenea**: non si aggiunge un termine, si dichiara che l'EAT può essere sottostimato di quella quota dopo sedute lunghe o intense; la calibrazione (SCI-EN-06) assorbe il bias.
- **Alternative scartate:**
  - MET «corretti» con l'RMR di Harris–Benedict (Kozey): Harris–Benedict è inaccurata negli atleti;
  - kcal da FC: equazioni non riviste in questa passata.
- **Stato:** **P** (testo PMC).
- **Provenance:** `estimated`.
- **Vettori:**
  - 60 min a 9,8 MET, 72 kg, RMR 1881,963 → lordo **705,6 kcal**, netto **627,185 kcal**.
  - Forza senza kcal, 60 min, 72 kg, RMR 1881,963 → 02054: lordo **252 kcal**, netto **173,584875 kcal**, intervallo fino a 02050: **353,584875 kcal**. Due strade nei test (virgola mobile e frazioni esatte) per ogni codice che una regola può scegliere.

#### SCI-EN-05 — Attività non da esercizio (NEAT) dai passi
- **Equazione:** `t_cammino [min] = passi / 100`; `NEAT_lordo [kcal] = 3,0 · W · t_cammino/60`; `NEAT_netto = NEAT_lordo − (RMR/1440) · t_cammino`.
- **Esclusione dei doppi conteggi:** si escludono i passi registrati dentro le finestre delle attività già contate come EAT (corsa, camminata registrata). Se il dispositivo non separa i passi (oggi: intervals.icu dà solo il totale del giorno), si sottrae la durata dell'attività × cadenza: **180/min di corsa, 100/min di cammino** (camminata, escursione). Correzione dell'11/11/2026: con 100 passi/min anche per la corsa un'ora di corsa (~10 000 passi) lasciava ~4000 passi contati due volte (≈ 140 kcal lorde). Il 180 viene da Luedke & Rauh 2021 (PMID 33575547 · [10.3389/fspor.2020.628348](https://doi.org/10.3389/fspor.2020.628348), A): 171,3 ± 8,3 e 177,1 ± 7,2 passi/min a 3,8–4,6 m/s in runner giovani; si usa il **lato alto** perché togliere qualche passo di troppo sottostima di poco la NEAT, mentre lasciarli li conterebbe due volte. Scelta ingegneristica ancorata alla fonte, non un valore della fonte. Una sessione **non contata** nell'EAT non toglie passi: il suo movimento resta nella NEAT, contato una volta come cammino. Bici, forza e nuoto non tolgono passi.
- **Attivazione:** v1 attiva dall'11/11/2026 dentro il TDEE fattoriale (interruttore `FACTORIAL_SWITCHES.factorial`). Un giorno **senza il conteggio dei passi** del dispositivo non ha NEAT (sconosciuto ≠ 0) e resta fuori dalla media.
- **Fonti:**
  - Tudor-Locke C et al. CADENCE-Adults. *Int J Behav Nutr Phys Act* 2019;16:8. PMID 30654810 · [10.1186/s12966-019-0769-6](https://doi.org/10.1186/s12966-019-0769-6). 100 passi/min corrispondono a 3 MET (moderato; PPV 91,4%) in adulti di 21–40 anni.
  - Equivalenza MET → kcal: SCI-EN-04.
- **Popolazione:** 76 adulti sani di 21–40 anni su tapis roulant, MET da calorimetria portatile.
- **Errore e limiti:**
  - 100 passi/min è una **soglia euristica**, non una curva. I passi quotidiani sparsi hanno spesso cadenza inferiore, quindi la stima tende a **sovrastimare**.
  - Non cattura la NEAT senza passi (stare in piedi, gesti).
  - Confidenza **bassa**, dichiarata. Il bias si riassorbe nella calibrazione (SCI-EN-06).
- **Alternative scartate:**
  - Ludlow & Weyand 2017 (PMID 28729390): modello accurato (SEE 1,06 mL·kg⁻¹·min⁻¹) ma l'equazione non è nell'abstract e il testo non è raggiungibile. Da riconsiderare se si legge il testo (backlog).
  - NEAT fissa per livello di attività: ignora i dati disponibili.
- **Stato:** **A**.
- **Provenance:** `estimated`.
- **Vettore:** 10 000 passi, 72 kg → lordo **360 kcal**, netto **229,308 kcal**.

#### SCI-EN-06 — TDEE fattoriale e calibrazione sul peso
- **TDEE fattoriale (giornaliero):** `TDEE_f = RMR + TEF + NEAT_netto + EAT_netto`. Le componenti sono definite in SCI-EN-01…05.
- **Identità di bilancio (*intake-balance*) su una finestra:** `TDEE_oss = EI_medio − ρ · dW/dt`.
  - `dW/dt` è la pendenza ai minimi quadrati delle pesate mattutine nella finestra, in kg/d.
  - `EI_medio` è la media dell'energia registrata nella finestra.
  - `ρ = f·39,5 + (1 − f)·7,6` in MJ/kg, cioè 39,5 MJ/kg per il grasso e 7,6 MJ/kg per il tessuto magro (Hall 2011).
  - `f` è la frazione della variazione di peso dovuta al grasso: default **0,5**, intervallo di incertezza 0,3–0,7. Per persone magre Forbes riporta che circa metà della differenza di peso (gemelli) e il 60–70% dell'aumento in sovralimentazione sono tessuto magro.
- **Fonti:**
  - Hall KD et al. *Lancet* 2011;378:826–37. PMID 21872751 · [10.1016/S0140-6736(11)60812-X](https://doi.org/10.1016/S0140-6736(11)60812-X), P: densità 39,5 e 7,6 MJ/kg; il fabbisogno iniziale di un individuo libero non si conosce meglio del ~5%.
  - Hall KD. *Int J Obes* 2008;32:573–6. PMID 17848938 · [10.1038/sj.ijo.0803720](https://doi.org/10.1038/sj.ijo.0803720), A: la regola dei 32,2 MJ/kg (7700 kcal/kg) **sovrastima** il deficit per chi ha poco grasso.
  - Forbes GB. *Ann N Y Acad Sci* 2000;904:359–65. PMID 10865771 · [10.1111/j.1749-6632.2000.tb06482.x](https://doi.org/10.1111/j.1749-6632.2000.tb06482.x), A.
  - Validazione del principio: Sanghvi A et al. *Am J Clin Nutr* 2015;102:353–8. PMID 26040640 · [10.3945/ajcn.115.111070](https://doi.org/10.3945/ajcn.115.111070), A. Con il modello e le pesate ripetute, la variazione di introito resta entro 40 kcal/d in media rispetto ad acqua doppiamente marcata più DXA; lo scarto individuale (RMSD) è di **215 kcal/d**.
- **Regole di qualità (scelte ingegneristiche, non da letteratura):**
  - finestra ≥ 14 giorni (default 28);
  - ≥ 10 pesate nella finestra;
  - ≥ 80% dei giorni con diario alimentare completo.
  - Altrimenti non si calibra e si mostra solo il TDEE fattoriale.
- **Incertezza mostrata:** `σ² = (ρ·σ_pendenza)² + (dW/dt · σ_ρ)²`, con σ_ρ dall'intervallo di f. L'errore di registrazione del cibo non è stimabile dall'app ed è dichiarato come limite. **Ordine di grandezza negli atleti:** introito dichiarato inferiore del **19%** (−2793 ± 1134 kJ/d) alla spesa misurata con acqua doppiamente marcata, 11 studi (Capling L et al. *Nutrients* 2017;9:1313. PMID 29207495 · [10.3390/nu9121313](https://doi.org/10.3390/nu9121313), A, 24/12/2026). Un diario incompleto abbassa `TDEE_oss` dello stesso ammontare; finché si registra allo stesso modo, il target ricavato resta coerente con il diario, ma il numero non è la spesa reale. Inoltre σ_pendenza tratta le pesate come indipendenti: l'acqua corporea le correla, quindi la σ è **ottimistica** (SNW-2902).
- **Uso:** si mostrano **entrambi** i valori, con provenienza. Il TDEE «adattato» usato per i target è `TDEE_oss` quando le regole di qualità sono soddisfatte; altrimenti `TDEE_f`.
- **TDEE fattoriale attivo dall'11/11/2026 (v1, interruttore `FACTORIAL_SWITCHES.factorial`):** media dei **7 giorni completi** prima di oggi che hanno i passi del dispositivo; per ogni giorno RMR (SCI-EN-01 con la media del peso di 7 giorni) + TEF (SCI-EN-03: diario completo del giorno, altrimenti 10% del TDEE) + NEAT_netto (SCI-EN-05) + EAT_netto (SCI-EN-04/07, una sessione un valore). Non si salva: è una vista, quindi lo storico non cambia. **Il target non lo usa ancora**: la regola «altrimenti `TDEE_f`» richiede una decisione di prodotto (backlog SNW-963). Dal 12/11/2026 forza e calisthenics hanno una stima dal Compendium, ma con un intervallo di sforzo largo e senza le sessioni live di Sinew.
- **Equivalente in chili (v1, 26/12/2026, SNW-663):** un'energia (kcal) si esprime in kg di variazione di peso dividendola per `ρ` della stessa identità, con f = 0,5 e l'intervallo con f = 0,3–0,7 (`energyEquivalentKg`, `packages/science`). È **un'equivalenza energetica, non la previsione di grasso perso o preso**: acqua, glicogeno e massa magra cambiano il numero. Vettore: 1000 kcal → 0,1777 kg (0,1398–0,2437), con due strade (kcal/kg e MJ/kg, scarto < 1e-9). Progress la mostra sul bilancio settimanale, sommata sui soli giorni con cibo registrato. Nessun numero esistente cambia: è una riga nuova.
- **Limiti:**
  - Variazioni di glicogeno e acqua (carboidrati, sale, carico) spostano il peso senza energia: per questo la finestra è lunga.
  - La finestra ignora l'adattamento dinamico della spesa, che è lento (semitempo ~1 anno secondo Hall 2011) ed è trascurabile su 2–4 settimane.
  - `f` è l'anello più debole: con peso stabile il suo effetto è piccolo.
- **Alternative scartate:**
  - Modello dinamico completo di Hall (equazioni di Forbes con i coefficienti): coefficienti nel supplemento e nell'articolo del 1987, non leggibili.
  - Regola dei 7700 kcal/kg: sovrastima per i soggetti magri.
- **Stato:** densità **P**; partizione e validazione **A**. Evidenza su `f` per atleti magri **debole**: dichiarato.
- **Provenance:** `TDEE_f` `derived`; `TDEE_oss` `derived` (da misurato + registrato).
- **Vettori:**
  - ρ(f = 0,5) = **5628,585 kcal/kg**; ρ(0,3) = 4103,728; ρ(0,7) = 7153,442.
  - EI_medio 2800 kcal e pendenza −0,05 kg/d → `TDEE_oss` = **3081,429 kcal/d**.

#### SCI-EN-07 — Dispendio della corsa in piano dalla distanza (MET per velocità)
- **Equazione:** `EAT_corsa_netto [kcal] = C · d · W / 210`, con `C = 0,179` mL O₂·kg⁻¹·m⁻¹ (costo **sopra il riposo**, indipendente dalla velocità), d in metri, W in kg, 210 = mL O₂·kg⁻¹ per kcal·kg⁻¹ nella convenzione del Compendium (1 MET = 3,5 mL·kg⁻¹·min⁻¹ ≈ 1 kcal·kg⁻¹·h⁻¹, cioè 3,5 × 60). MET equivalente della velocità media, per confronto con il Compendium: `MET_eq = 1 + C · v / 3,5`, v in m/min.
- **Perché così e non con i codici del Compendium:** la tabella per codice non è leggibile (vedi SCI-EN-04); il costo per metro sì, ed è la grandezza fisiologica che i MET per velocità approssimano. È già netto del riposo **individuale** (misurato nello studio), quindi entra nel TDEE senza sottrarre l'RMR e senza doppio conteggio.
- **Fonti:**
  - di Prampero PE, Atchou G, Brückner JC, Moia C. *Eur J Appl Physiol Occup Physiol* 1986;55:259–66. PMID 3732253 · [10.1007/BF02343797](https://doi.org/10.1007/BF02343797), **A**: C = 0,179 ± 0,017 mL O₂·kg⁻¹·m⁻¹ sopra il riposo, uguale in maratoneti e mezzofondisti e **indipendente dalla velocità** del tapis roulant.
  - Lacour JR, Bourdin M. *Eur J Appl Physiol* 2015;115:651–73. PMID 25681108 · [10.1007/s00421-015-3115-y](https://doi.org/10.1007/s00421-015-3115-y), **A** (revisione): differenze di circa il 20% tra runner; aumento con la velocità smorzato fino a 6–7 m/s; fatica prolungata fino a +10%.
  - Convenzione MET: Herrmann 2024 (PMID 38242596), **P**. Contesto: Ainsworth BE et al. 2011 Compendium. *Med Sci Sports Exerc* 2011;43:1575–81. PMID 21681120 · [10.1249/MSS.0b013e31821ece12](https://doi.org/10.1249/MSS.0b013e31821ece12), A (solo l'impianto; nessun valore per codice letto).
- **Popolazione:** 36 runner amatoriali maschi, 17–52 anni, tapis roulant in piano.
- **Dominio d'uso (scelta ingegneristica dichiarata):** velocità media 2–6 m/s (7,2–21,6 km/h). Il limite alto è il lato basso dei 6–7 m/s di Lacour; il limite basso è la transizione cammino/corsa e **non viene da una fonte**. Fuori dal dominio, o senza distanza, la sessione passa al ramo dispositivo di SCI-EN-04 o non si conta.
- **Errore atteso:** DS tra individui 0,017/0,179 = **9,5%** (mostrata come σ); intervallo tra runner ~20% (Lacour). Conversione O₂ → kcal con la convenzione del Compendium («circa» 1 kcal): l'equivalente calorico reale varia di qualche punto con il quoziente respiratorio. Da sommare: fatica (fino a +10%), EPOC (6–15% del netto, non aggiunto: SCI-EN-04).
- **Limiti:** **dislivello e vento non sono modellati** (studio in piano su tapis roulant): in salita o su sterrato la stima è bassa (backlog SNW-961). La distanza è quella registrata dal dispositivo (GPS).
- **Confronto con il Compendium 2024 (12/11/2026, codici letti sul sito, nel PDF e nella guida):** il `MET_eq` di SCI-EN-07 alla stessa velocità resta entro il 5% dei codici di corsa: 6 mph 9,23 contro 12050 = 9,3; 7 mph 10,60 contro 12070 = 11,0 (−3,6%); 8 mph 11,97 contro 12090 = 12,0; 8,6 mph 12,80 contro 12100 = 12,5 (+2,4%); 10 mph 14,72 contro 12120 = 14,8 (test nel codice). La corsa resta su SCI-EN-07: è per distanza (non per fascia) e netta del riposo individuale.
- **Alternative scartate:** MET per velocità dai codici 12xxx del Compendium (a fasce; il costo per metro dà lo stesso ordine di grandezza in modo continuo, vedi confronto); equazione ACSM per la corsa (Hall 2004, PMID 15570150, A, la trova accurata, ma i coefficienti non sono nell'abstract); kcal dell'orologio come default (Shcherbina 2017: ≥ 20% di errore).
- **Stato:** **A** (costo per metro), **P** (convenzione MET). Evidenza su popolazione maschile amatoriale: per donne e atleti d'élite è un'estrapolazione (Lacour: costo simile a parità di massa nelle donne).
- **Interruttore / versione:** v1 attiva dall'11/11/2026 (`FACTORIAL_SWITCHES.runningModel`); spenta, la corsa usa le kcal dell'orologio.
- **Provenance:** `estimated`.
- **Vettore:** 10 km in 50 min (3,333 m/s), 72 kg → netto **613,714286 kcal** (σ 58,285714), MET_eq **11,228571**. Due strade nei test: virgola mobile e frazioni esatte.

### Composizione corporea

#### SCI-BC-01 — Massa magra da BIA (S400), sperimentale
- **Equazione (Matias 2021):** `FFM [kg] = −2,261 + 0,327·H²/R + 0,525·W + 5,462·S`; `BF% = (W − FFM)/W · 100`.
- **Unità:** H statura in **cm**; R resistenza a 50 kHz in Ω; W in kg; S = 1 maschio.
- **Fonte:** Matias CN et al. *Int J Sports Med* 2021;42:27–32. PMID 32770535 · [10.1055/a-1179-6236](https://doi.org/10.1055/a-1179-6236). Validazione esterna: Campa F et al. *Nutrition* 2022;102:111694. PMID 35810579 · [10.1016/j.nut.2022.111694](https://doi.org/10.1016/j.nut.2022.111694). Su 50 uomini allenati alla forza, rispetto a DXA: bias −0,89 kg (n.s.), R² 0,91, nessun bias proporzionale; le equazioni generaliste sovrastimano la FFM di 4,1–5,4 kg.
- **Popolazione:** 142 atleti di alto livello, 22,9 ± 5,0 anni; riferimento modello a 4 compartimenti; BIA **mano–piede**, sensibile alla fase, 50 kHz, supina.
- **Errore:** limiti di accordo intorno al ±10% (validazione incrociata), R² 0,94.
- **Limiti (perché è spenta di default e ha confidenza «bassa»):**
  1. La S400 misura **piede–piede**, in piedi: è una geometria diversa da quella di derivazione, quindi applicarla è un'estrapolazione. Bennett 2024 (PMID 39047869 · [10.1016/j.clnesp.2024.07.009](https://doi.org/10.1016/j.clnesp.2024.07.009), A) trova differenze fino a **8,8 kg** di FFM tra dispositivi con le stesse equazioni.
  2. La revisione sistematica Oliver 2026 (PMID 41718193 · [10.3390/jfmk11010065](https://doi.org/10.3390/jfmk11010065), A) trova la BIA non equivalente al 4C a livello individuale: limiti di 15–20 punti di BF% e oltre ±6 kg di FFM.
  3. Per il piede–piede negli atleti, Nickerson 2019 (PMID 30789577 · [10.1519/JSC.0000000000002999](https://doi.org/10.1519/JSC.0000000000002999), A) trova la FFM accettabile (±5,15 kg) ma la BF% individuale non valida per bias proporzionale.
  4. Senza DXA o un altro riferimento non si può tarare: SNW-226 resta in V1.1.
  5. **Forma dell'indice (chiusa il 17/11/2026):** l'abstract riporta «0,327·Stature/Resistance». Il testo primario di Matias non è in PMC né raggiungibile; il **testo integrale di uno studio indipendente che applica questa equazione** — Bennett 2024, PMC13660997 (gruppo Shepherd/Heymsfield) — scrive: «resistance index (RI) was expressed as height (Ht) in centimeters squared and resistance (R) measured at 50 kHz» e «the large impact of the RI … on predicting FFM in this equation (RI · 0.327)». Anche Kyle 2001 (A) scrive esplicitamente «height²/resistance». Con H/R il risultato sarebbe impossibile (BF% > 40% per un atleta, test nel codice). **24/12/2026:** l'abstract su PubMed scrive ora per esteso «Stature²/Resistance», con statura in cm: conferma diretta dalla fonte primaria. **Forma H²/R confermata** anche su fonte secondaria letta per intero (P di Bennett), coefficienti dall'abstract di Matias (A).
- **Uso:** dal 17/11/2026 entra solo dentro SCI-BC-04 (intervallo con SCI-BC-03), acceso dall'utente, con confidenza «bassa» e banda d'errore. Non alimenta l'RMR (SCI-EN-02) né i target.
- **Alternative scartate:** l'algoritmo proprietario della bilancia (non documentato) e le equazioni generaliste (sovrastimano negli atleti, Campa 2022).
- **Stato:** **A** (coefficienti) + forma dell'indice confermata su testo integrale secondario (Bennett 2024, P).
- **Interruttore / versione:** v1; argomento `enabled` della funzione (`ffmFromBia`), acceso solo tramite SCI-BC-04.
- **Provenance:** `estimated`.
- **Vettore:** M, 178 cm, R 500 Ω, 72 kg → FFM **61,722336 kg**, BF% **14,2745**.

#### SCI-BC-03 — Massa magra da impedenza, equazione di confronto (Deurenberg 1991)
- **Equazione (adulti ≥ 16 anni):** `FFM [kg] = 0,340·10⁴·H²/Z + 15,34·H + 0,273·W − 0,127·A + 4,56·S − 12,44`; `BF% = (W − FFM)/W · 100`.
- **Unità:** H statura in **metri** (il fattore 10⁴ rende H² in cm²); Z impedenza in Ω (la S400 dà |Z| a 50 kHz); W kg; A anni; S = 1 maschio. La codifica del sesso non è scritta nell'abstract: S = 1 maschio è l'unica lettura coerente con il coefficiente positivo (gli uomini hanno più FFM a parità di altri fattori) e con l'articolo gemello degli stessi autori (BMI, PMID 2043597: «males = 1»). Dichiarata come inferenza.
- **Fonte:** Deurenberg P, van der Kooy K, Leenen R, Weststrate JA, Seidell JC. *Int J Obes* 1991;15:17–25. PMID 2010255 (nessun DOI in PubMed).
- **Popolazione:** 661 adulti (16–83 anni) olandesi della popolazione generale, riferimento **densitometrico** (modello a 2 compartimenti), BIA tetrapolare; validazione incrociata interna.
- **Errore:** R² 0,93, SEE 2,63 kg (5,0%).
- **Perché entra (solo come confronto):** è l'unica equazione con coefficienti leggibili che usa |Z| (non R e Xc), peso, statura, età e sesso, ricavata su adulti; affiancata a SCI-BC-01 mostra quanto cambia il risultato al cambiare della popolazione di derivazione. Non è per atleti e il riferimento 2C è inferiore al 4C (Campa 2024 lo escluderebbe): da sola non sarebbe adottata.
- **Limiti:** popolazione generale; mano–piede; riferimento 2C; età fuori da 16–83 rifiutata (`out_of_range`).
- **Stato:** **A** (abstract troncato a 250 parole, equazione completa leggibile).
- **Interruttore / versione:** v1 dal 17/11/2026, argomento `enabled`; usata solo dentro SCI-BC-04.
- **Provenance:** `estimated`, confidenza «bassa».
- **Vettore:** M, 178 cm, Z 500 Ω, 72 kg, 30 anni → FFM **56,81632 kg**, BF% **21,088444** (test a due vie: virgola mobile e frazioni esatte).

#### SCI-BC-04 — Stima di riferimento dalla S400 (intervallo tra equazioni, banda, riferimento esterno)
- **Domanda dell'utente (17/11/2026):** «con l'impedenza presa dalla bilancia metti una stima più precisa possibile così da avere una reference».
- **Evidenza chiave:** la revisione sistematica Campa 2024 (PMID 38812005 · [10.1186/s12967-024-05272-x](https://doi.org/10.1186/s12967-024-05272-x), **P**, PMC11137940) raccoglie 106 equazioni BIA ricavate con metodi di riferimento e **non ne trova nessuna per il piede–piede** («no predictive equations for hand to hand and leg to leg technology … equations typically owned by manufacturers»). Bennett 2024 (**P**) mostra che le equazioni pubblicate applicate ad altri strumenti danno errori costanti di −2,7…−4,6 kg di FFM e limiti di accordo fino a −5,9…+12,1 kg; Oliver 2026 (**P**, PMC12922097) trova la BIA non equivalente al 4C a livello individuale ma osserva che un bias anche grande con limiti stretti «allows for a straightforward correction». **Non esiste quindi una stima «precisa» per la S400**: la scelta più onesta è un riferimento con il suo margine, buono per la tendenza e tarabile con un riferimento esterno.
- **Regola:**
  1. **Dati:** solo pesate **in protocollo** (SCI-BC-02) con |Z| a 50 kHz; si usano quelle dei **7 giorni** che finiscono con l'ultima (al massimo 14). La media di peso e |Z| riduce il rumore da un giorno all'altro (Slinde 2001, SCI-BC-02), **non** il bias.
  2. **Equazioni:** SCI-BC-01 (atleti, 4C) e SCI-BC-03 (adulti, 2C) applicate alla media; si mostra l'**intervallo** tra le due (FFM e BF%), mai un numero solo. Il valore centrale esiste solo nei dati (`Quantity.value`), non sullo schermo.
  3. **Banda individuale:** ±**5,15 kg** di FFM (limiti di accordo al 95% del piede–piede in atleti maschi contro un modello 3C, Nickerson 2019, A), convertita in punti di BF% al peso medio (`5,15/W·100`). È l'unico errore misurato su questa geometria in atleti; vale per una singola stima.
  4. **Riferimento esterno (DXA, plicometria, app Xiaomi, altro):** dal 18/11/2026 sono **più riferimenti nel tempo** e la correzione è definita in **SCI-BC-05**. Il singolo riferimento della v1 (giorno, BF%, metodo) si legge come un riferimento della v2 e dà gli stessi numeri (vettore sotto).
- **Parametri di prodotto (non fisiologici, dichiarati):** finestra 7 giorni, massimo 14 pesate, ±3 giorni attorno a ogni riferimento, finestra mattutina 04:00–10:59 che precompila «in protocollo» (la persona conferma o spegne con un tocco).
- **Perché spenta di default:** nessuna equazione validata per il piede–piede (Campa 2024), errore individuale ±5 kg, estrapolazione di strumento e postura (Bennett 2024). La persona la accende in Impostazioni › Bilancia; lo stato si sincronizza (`body_composition_settings`).
- **Cosa non fa:** non alimenta l'RMR (SCI-EN-02), il TDEE né i target; non interpreta Z250/Z50 (nessuna fonte letta che lo leghi a ECW/ICW con coefficienti per questa bilancia: il rapporto resta un dato grezzo); non usa la reattanza né l'angolo di fase (la S400 non li fornisce).
- **Alternative scartate:**
  - Kyle 2001 (PMID 11312069 · [10.1016/s0899-9007(00)00553-0](https://doi.org/10.1016/s0899-9007(00)00553-0), A): richiede la **reattanza** (gli autori la dicono essenziale); la S400 non la dà.
  - Sun 2003 (PMID 12540391 · [10.1093/ajcn/77.2.331](https://doi.org/10.1093/ajcn/77.2.331), A): riferimento multicompartimentale, ma i **coefficienti non sono nell'abstract** e il testo non è leggibile.
  - Jebb 2000 (PMID 10743490 · [10.1017/s0007114500000155](https://doi.org/10.1017/s0007114500000155), A): equazione per il piede–piede (Tanita) contro il 4C, la più vicina alla S400, ma **coefficienti non nell'abstract** e testo non in PMC. Da recuperare (backlog SNW-1241).
  - Bousbiat 2011 (PMID 21915720 · [10.1007/s11517-011-0827-y](https://doi.org/10.1007/s11517-011-0827-y)) e Jaffrin 2014 (PMID 24918180 · [10.1260/2040-2295.5.2.123](https://doi.org/10.1260/2040-2295.5.2.123)), A: equazioni piede–piede contro DXA, coefficienti non nell'abstract.
  - Algoritmo proprietario Xiaomi: non documentato (Bennett 2024 trova che gli algoritmi del costruttore possono andare meglio delle equazioni pubbliche, ma non sono verificabili).
  - Una sola equazione: darebbe un numero finto-preciso; la distanza tra le due è parte dell'incertezza reale.
- **Stato:** regola **P/A** come sopra; le soglie di prodotto sono scelte da noi.
- **Interruttore / versione:** v1 attiva dal **17/11/2026** (record `body_composition_settings.estimateEnabled`, spento se assente o invalido); argomento `enabled` di `bodyCompositionReference`.
- **Provenance:** `estimated`, confidenza `low`, `extrapolated: true`.
- **Vettori (due strade, virgola mobile e frazioni esatte):**
  - pesate 72/71,6/72,4 kg e 500/510/490 Ω (medie 72 kg, 500 Ω), M, 178 cm, 30 anni → FFM **56,81632–61,722336 kg**, BF% **14,274533–21,088444**, banda ±5,15 kg = ±**7,152778** punti;
  - riferimento DXA 15,0% sugli stessi giorni, oggi 71 kg e 505 Ω → scarti **−0,725467…+6,088444** punti, BF% corretta **14,573525–14,820996**.
- **Rendiconto:** nessun numero salvato cambia (le stime si calcolano quando si mostrano; i record grezzi non contengono valori derivati).

#### SCI-BC-05 — Calibrazione con più riferimenti esterni (DXA, plicometria, app Xiaomi, altro)
- **Domanda dell'utente (18/11/2026):** calibrare la stima del grasso con il valore di BF che mostra l'app Xiaomi, inserendolo ogni tanto; più riferimenti nel tempo, ognuno con data, BF% e fonte.
- **Evidenza e limite (dichiarato):** l'algoritmo Xiaomi è proprietario e **non è un metodo di riferimento** (Campa 2024, SCI-BC-01/03/04: le equazioni dei costruttori non sono pubbliche né validate con un criterio; Bennett 2024 lo osserva senza poterlo verificare; Oliver 2026: la BIA non è equivalente al 4C a livello individuale). Un valore Xiaomi **allinea** la nostra stima a quell'app (utile per vedere la stessa tendenza), **non la rende più accurata**. DXA e plicometria sono metodi di riferimento (con il loro errore e la loro variabilità d'idratazione), ma anche loro non rendono accurata la singola pesata: tolgono un bias costante, non il rumore.
- **Regola:**
  1. **Fonti:** `dxa`, `skinfold`, `xiaomi_app`, `other`. DXA e plicometria sono il gruppo «di riferimento»; app Xiaomi e «altro» (qualità sconosciuta) il gruppo «di allineamento».
  2. **Scarto per riferimento e per equazione:** `scarto_i(rif) = BF_i(pesate in protocollo entro ±3 giorni dal giorno del riferimento) − BF_rif` (come SCI-BC-04). Senza pesate entro 3 giorni il riferimento resta salvato ma non si confronta.
  3. **Finestra:** contano solo i riferimenti a **≤ 90 giorni** dall'ultima pesata in protocollo (una stagione: oltre, idratazione, massa e posizione sono cambiate abbastanza da rendere dubbio un bias costante), e **al massimo i 5 più recenti** del gruppo vincente. Soglie di prodotto, non fisiologiche.
  4. **Priorità:** se c'è almeno un riferimento DXA/plicometria nella finestra contano **solo quelli**; i valori Xiaomi/altro restano elencati come «non usati». Senza di essi contano i valori di allineamento.
  5. **Aggregazione: mediana** degli scarti per ciascuna equazione (non la media). Motivo: con pochi punti (1–5) un solo giorno anomalo (digiuno, idratazione, DXA dopo un allenamento) sposta la media in modo proporzionale, la mediana no; con 1–2 valori coincide con la media. Corretta: `BF_i(oggi) − mediana_i`, mostrata come intervallo tra le equazioni.
  6. **Etichetta e confidenza:** gruppo di riferimento → «Calibrato su DXA o plicometria»; solo Xiaomi → «Allineato a Xiaomi»; Xiaomi con «altro» o solo «altro» → «Allineato ai riferimenti inseriti». La **confidenza resta «bassa» in ogni caso** (`Quantity.confidence` non ha livelli più alti e non c'è evidenza per promettere di più): DXA/plicometria prevalgono, ma non rendono la stima più sicura della singola pesata. Per Xiaomi e «altro» la schermata dice in chiaro che non è più accurata.
- **Alternative scartate:** media degli scarti (sensibile a un giorno anomalo); un peso maggiore ai DXA in una media mista (l'unico peso difendibile sarebbe una stima dell'errore di ciascun metodo, non letta); mischiare Xiaomi e DXA nello stesso scarto (mescolerebbe due significati diversi di «riferimento»); finestra più lunga di 90 giorni.
- **Stato:** regola di prodotto su basi **P/A** di SCI-BC-04; le soglie (90 giorni, 5 riferimenti, ±3 giorni) sono scelte nostre e dichiarate.
- **Interruttore / versione:** v1 attiva dal **18/11/2026**; argomento `enabled` di `calibrateWithReferences`, usato solo con la stima accesa (`body_composition_settings.estimateEnabled`); senza riferimenti nessuna correzione. Dati (dal 26/12/2026, SNW-1302): ogni riferimento è un **record** della collezione `body_composition_references` (`{id, day, bodyFatPercent, source}`, al massimo 60), così due dispositivi che ne aggiungono uno ciascuno offline non si sovrascrivono; `body_composition_settings` è in **versione 3** e tiene solo l'interruttore. Le versioni vecchie si leggono ancora: la v2 (`references` in elenco) e la v1 (un solo `reference` con `method`, `skinfolds` con la s, id fisso) restano visibili come riferimenti e, al primo salvataggio nella sezione, ognuno diventa un record con lo **stesso id** (due dispositivi concordano) e l'impostazione passa alla v3; non si riscrive alla lettura. Un riferimento eliminato lascia una lapide con il suo id e non torna dal vecchio elenco.
- **Provenance:** `estimated`, confidenza `low`, `extrapolated: true`.
- **Vettori (due strade, virgola mobile e frazioni esatte):**
  - un solo DXA 15,0% sugli stessi giorni, oggi 71 kg e 505 Ω → identico a SCI-BC-04: scarti **−0,725467…+6,088444**, BF% corretta **14,573525–14,820996**;
  - tre DXA su pesate 72 kg e 500 Ω (BF equazioni 14,274533 e 21,088444) con valori 14, 16 e 30% (30 è un giorno anomalo) → mediana 16: scarti **−1,725467…+5,088444** (la media di 20 darebbe −5,7…+1,1);
  - DXA 15% + Xiaomi 9% + altro 25% → il risultato è quello del solo DXA (gli altri due «non usati»); Xiaomi da solo → «Allineato a Xiaomi».
- **Rendiconto:** nessun numero salvato cambia; chi aveva un solo riferimento vede gli stessi valori (la tessera ora si chiama «Grasso calibrato» o «Grasso allineato»).

#### SCI-BC-02 — Protocollo di misura (BIA e peso)
- **Regola:**
  - pesata **mattutina, a digiuno, dopo la minzione, prima di bere e dell'esercizio**, stessa bilancia e stessa superficie;
  - le misure fuori protocollo restano visibili ma escono dal trend e dalla calibrazione (SCI-EN-06).
- **Fonti (A):**
  - Slinde 2001 (PMID 11566645 · [10.1093/ajcn/74.4.474](https://doi.org/10.1093/ajcn/74.4.474)): l'impedenza scende dopo ogni pasto per 2–4 h, in modo additivo, e la BF% calcolata varia fino al 9,9% (uomini) nell'arco della giornata;
  - Saunders 1998 (PMID 9624647 · [10.1097/00005768-199806000-00017](https://doi.org/10.1097/00005768-199806000-00017)): in atleti di endurance la BIA interpreta come grasso la maggior parte delle variazioni di liquidi (82–128%);
  - Androutsos 2015 (PMID 25158295 · [10.1111/jhn.12259](https://doi.org/10.1111/jhn.12259)): con il piede–piede l'effetto di cibo e bevande è di circa 1 punto di BF%, entro l'imprecisione del metodo.
- **Nota:** le fonti divergono sull'entità dell'effetto del pasto. Si sceglie il protocollo più restrittivo perché non costa nulla all'utente: la misura è al risveglio.
- **Attivazione (26/12/2026, SNW-314):** la pesata non ha l'ora, quindi **l'app non decide mai da sola** che una pesata è fuori protocollo. Nel Check-in l'utente può segnarla «Non a digiuno o non al mattino» (`WeighIn.outOfProtocol`): resta salvata e visibile, ma `weightSeries` la lascia fuori, quindi esce dal trend, dalle medie, dagli obiettivi di peso e dalla calibrazione osservata (SCI-EN-06). Una pesata senza indicazione conta come in protocollo. Se il giorno ha anche una pesata in protocollo, vale quella. **Prima/dopo:** nessun numero dell'utente cambia (nessuna pesata esistente ha il segno).

### Nutrizione

#### SCI-NU-01 — Proteine giornaliere
- **Target di default:** `1,6 g · kg⁻¹ · d⁻¹`. Intervallo mostrato 1,4–2,0. **In deficit calorico non si mostra ancora nessun numero.** Denominatore deciso il 25/12/2026: 2,3–3,1 è per kg di **massa magra** (FFM) e non si moltiplica mai per il peso corporeo (vedi «Proteine in deficit»).
- **Fonti:**
  - Morton RW et al. Revisione sistematica, meta-analisi e meta-regressione. *Br J Sports Med* 2018;52:376–84. PMID 28698222 · [10.1136/bjsports-2017-097608](https://doi.org/10.1136/bjsports-2017-097608). Su 49 RCT e 1863 partecipanti, oltre **1,62 g/kg/d** non ci sono ulteriori guadagni di FFM con allenamento contro resistenza.
  - Jäger R et al. ISSN Position Stand. *J Int Soc Sports Nutr* 2017;14:20. PMID 28642676 · [10.1186/s12970-017-0177-8](https://doi.org/10.1186/s12970-017-0177-8): 1,4–2,0 g/kg/d per la maggior parte degli sportivi; 2,3–3,1 in ipocalorica per atleti allenati alla forza; dosi da 0,25 g/kg (20–40 g) ogni 3–4 h. Riletto in parte il 25/12/2026 (elenco delle posizioni e sezione sull'assunzione raccomandata, non tutto l'articolo): il «2,3–3,1 g/kg/d» compare solo nell'elenco, **senza denominatore e senza citazione**.
  - Helms ER et al. Revisione sistematica (6 studi). *Int J Sport Nutr Exerc Metab* 2014;24:127–38. PMID 24092765 · [10.1123/ijsnem.2013-0054](https://doi.org/10.1123/ijsnem.2013-0054), A (24/12/2026): in atleti magri allenati alla forza e in restrizione calorica «2,3–3,1 g/kg **di FFM**», crescenti con la restrizione e la magrezza. Testo integrale non letto.
  - Endurance: Kato H et al. *PLoS One* 2016;11:e0157406. PMID 27322029 · [10.1371/journal.pone.0157406](https://doi.org/10.1371/journal.pone.0157406), A (24/12/2026): 6 uomini, ossidazione dell'aminoacido indicatore dopo 20 km, fabbisogno medio **1,65** e assunzione raccomandata **1,83 g/kg/d**. Revisione dello stesso metodo: Matsumoto M et al. *J Nutr* 2023;153:3472–89. PMID 37573015 · [10.1016/j.tjnut.2023.07.015](https://doi.org/10.1016/j.tjnut.2023.07.015), A: fabbisogni medi 1,65–2,10 g/kg/d negli atleti di endurance.
- **Proteine in deficit (SNW-2903, letto il 25/12/2026, ricerca su PubMed):**
  - **Denominatore: massa magra.** Lo dicono l'abstract di Helms 2014 («per kg di FFM»), il testo integrale di Refalo 2025 (con Helms fra gli autori), che riporta quella raccomandazione come «2,3–3,1 g/kg FFM», e la posizione ISSN 2026 sul calo di peso, Aragon et al. (PMID 42867412 · [10.1080/15502783.2026.2740266](https://doi.org/10.1080/15502783.2026.2740266), letti i passi sulle proteine), che cita Helms allo stesso modo. L'ISSN 2017 aveva solo omesso «di FFM».
  - Refalo MC, Trexler ET, Helms ER. *Strength Cond J* 2025 · [10.1519/SSC.0000000000000888](https://doi.org/10.1519/SSC.0000000000000888), **P** (testo integrale; non indicizzato su PubMed): meta-regressione bayesiana di 29 studi, 729 persone non obese allenate alla forza e in deficit. Pendenza 0,07 per g/kg di peso (95% HDI −0,01–0,14) e 0,06 per g/kg di FFM (0,01–0,12); la perdita di FFM si annulla verso **1,9 g/kg di peso** o **2,5 g/kg di FFM**; intervalli 1,9–3,2 g/kg di peso o 2,5–4,2 g/kg di FFM. Effetto **piccolo**, eterogeneità fra studi 83–85%, analisi dichiarata esplorativa; più debole nelle donne, più forte nei magri. Gli autori preferiscono la FFM quando la stima è ragionevolmente accurata.
  - Studi singoli (solo abstract): Longland 2016 (PMID 26817506 · [10.3945/ajcn.115.119339](https://doi.org/10.3945/ajcn.115.119339)), 2,4 contro 1,2 g/kg/d con deficit del 40%: massa magra +1,2 contro +0,1 kg; Mettler 2010 (PMID 19927027 · [10.1249/MSS.0b013e3181b2ef8e](https://doi.org/10.1249/MSS.0b013e3181b2ef8e)), ~2,3 contro ~1,0 g/kg: −0,3 contro −1,6 kg. Tutti e due per kg di **peso**.
  - **Regola per quando si mostrerà:** con una FFM ragionevolmente accurata, intervallo per kg di FFM; senza, 1,9–3,2 g/kg di peso, dichiarato esplorativo. I due denominatori non si mescolano. Vettore: 72 kg con il 15% di grasso (FFM 61,2 kg) → 2,3–3,1 g/kg FFM = **141–190 g/d** (lo stesso intervallo per kg di peso darebbe 166–223 g: sbagliato); soglia di Refalo 1,9 × 72 = 137 g o 2,5 × 61,2 = 153 g.
  - **Dubbio che resta:** nessuno di questi testi studia atleti di **endurance** o ibridi in deficit. Witard 2019 (PMID 30507259 · [10.1123/ijsnem.2018-0267](https://doi.org/10.1123/ijsnem.2018-0267), solo abstract, atletica leggera) dice soltanto che oltre 1,6 g/kg può essere ottimale in restrizione. Anche l'aggiunta di 1,8 g/kg nei giorni di carico di corsa resta non decisa (SNW-6200).
- **Riferimento kg (fuori dal deficit):** peso corporeo (trend), come negli studi.
- **Limiti:** il break point di 1,62 ha un intervallo di confidenza ampio (dichiarato nell'articolo come stima). Il valore predefinito viene da studi sulla forza; per l'endurance le stime (campioni piccoli, metodo a breve termine) stanno nella **parte alta** dell'intervallo mostrato: nei giorni di carico di corsa 1,6 può essere poco. Oggi nessun numero proteico è usato dall'app.
- **Stato:** **A** (abstract di Morton 2018 riletto su PubMed il 26/12/2026: «oltre 1,62 g/kg/d nessun ulteriore guadagno di FFM»).
- **Provenance:** il target non è una misura (`derived` dalla regola).
- **Vettore:** 72 kg → **115,2 g/d**.
- **Attivazione (26/12/2026, SNW-311):** `proteinTarget` in `packages/science` (v1), con doppio calcolo (decimali e centigrammi interi) nel test. Intervallo 1,4–2,0 → 72 kg: 100,8–144 g. Con l'obiettivo energetico sotto il fabbisogno (scarto negativo nel profilo) **non restituisce nessun numero** (`withheld`), come da regola sopra. Progress la mostra come «Proteine di riferimento» accanto alla media consumata, sul peso medio del trend. Interruttore: nessuno oltre alla regola del deficit. **Prima/dopo:** nessun numero esistente cambia, la riga è nuova.

#### SCI-NU-02 — Carboidrati e grassi (V1: residuo e preferenza)
- **Regola V1:**
  - carboidrati = energia del target − proteine − grassi;
  - grassi = preferenza dell'utente, dichiarata come **preferenza e non raccomandazione scientifica**: nessuna fonte con soglia numerica è stata letta in questa passata.
- **Riferimento mostrato:** l'ISSN (Kerksick 2017, PMID 28919842 · [10.1186/s12970-017-0189-4](https://doi.org/10.1186/s12970-017-0189-4), A) indica 8–12 g/kg/d per massimizzare il glicogeno nei carichi elevati e 30–60 g/h durante sforzi > 60–70 min. Burke 2011 (PMID 21660838 · [10.1080/02640414.2011.585473](https://doi.org/10.1080/02640414.2011.585473), A) indica 30–60 g/h e fino a 90 g/h oltre 2,5 h.
- **Non adottato:** le fasce giornaliere graduate per carico (3–5 / 5–7 / 6–10 / 8–12 g/kg). Sono nei testi integrali di Burke 2011 e ACSM 2016 (PMID 26891166), non leggibili qui. La periodizzazione dei carboidrati resta nel backlog (SNW-2510); il «durante» è in SCI-NU-05.

#### SCI-NU-03 — Valori nutrizionali di un alimento generico: fonte di riferimento (USDA FoodData Central)
- **Regola:** «recupera, non inventare». Per un alimento generico i valori per 100 g si prendono da una **scheda** di USDA FoodData Central (FDC), tipi di dato **Foundation** (analisi di laboratorio) e **SR Legacy** (tabelle di riferimento). L'AI non scrive nessun numero: traduce il nome in parole di ricerca inglesi e **sceglie la scheda** per id fra quelle restituite (un id non offerto è rifiutato in codice); il modello non vede mai i valori della scheda. «Branded», «Survey (FNDDS)» e «Experimental» non si usano.
- **Estrazione (per 100 g, `nutrientNumber` della scheda):** energia = 208 in KCAL (ripiego dichiarato: 958 o 957 «Atwater» in KCAL; poi 268 in kJ ÷ 4,184, dichiarato come «calcolato dai kJ»; un valore in kJ sotto 208 non si legge mai come kcal); proteine 203; carboidrati = 205 («per differenza», che **comprende la fibra**) − fibre 291, mai sotto 0, dichiarato come «senza la fibra» (se la scheda non dà la fibra si lascia 205 e si dichiara che potrebbe comprenderla); grassi 204; fibre 291; zuccheri 269 o 269.3; saturi 606; **sale (g) = sodio 307 (mg) × 2,5 ÷ 1000**, dichiarato come «calcolato dal sodio». Un nutriente assente dalla scheda resta sconosciuto (mai 0). Arrotondamento a 3 decimali (kcal a 1).
- **Conversione sodio→sale:** 1 g di sodio = 2,5 g di sale (fattore dell'allegato I del Reg. UE 1169/2011): vettore a mano **36 mg → 0,09 g**, 37 mg → 0,0925 → 0,093 g. Riletto il 24/12/2026 nel testo del regolamento (legislation.gov.uk, allegato I: «sale = sodio × 2,5»), **P**.
- **Definizione dei carboidrati (24/12/2026):** Sinew usa quella delle etichette europee, Reg. UE 1169/2011 allegato I (**P**): «qualsiasi carboidrato metabolizzato dall'uomo», polioli compresi, quindi **senza fibra**, che ha il suo fattore (allegato XIV: carboidrati 4, polioli 2,4, proteine 4, grassi 9, alcol 7, acidi organici 3, fibre 2 kcal/g). I carboidrati «per differenza» delle tabelle statunitensi comprendono la fibra: FAO Food and Nutrition Paper 77, cap. 2 ([y5022e03](https://www.fao.org/4/y5022e/y5022e03.htm), **P**): disponibili = totali − fibra. Vettori a mano: 3,43 − 0,2 = **3,23 g**; 60,3 − 24,9 = **35,4 g**. Limite: la fibra di FDC e quella delle etichette possono usare metodi di analisi diversi.
- **Licenza:** letta il 25/12/2026 nella guida ufficiale ([api-guide](https://fdc.nal.usda.gov/api-guide/), **P**): dati di pubblico dominio, pubblicati con CC0 1.0; nessun permesso richiesto, si chiede di citare la fonte. Si cita la fonte comunque (nome, tipo di dato, id, data di lettura, link alla scheda).
- **Popolazione e limiti:** alimenti **statunitensi e generici**, non il prodotto che l'utente ha in mano e non le ricette italiane; i valori Foundation sono medie di campioni analizzati (numero di campioni nella scheda), SR Legacy è congelata (ultimo aggiornamento 2018) e vari valori derivano da calcolo o da altri paesi. Per i **liquidi (ml)** la scheda dà 100 g, non 100 ml: oggi non si offre (serve la densità). Se il prodotto ha l'etichetta o una scheda Open Food Facts, **vince quella**; l'interfaccia lo dice.
- **Provenienza:** nuova `source = reference` nel Food, con `reference` {provider, id, nome, tipo di dato, data}; l'indirizzo della scheda si ricava dall'id. Mai «verificato» in automatico: `confirmed = false`. Se la persona aveva già altri valori propri, la fonte del cibo non cambia e la scheda resta come nota.
- **Forma della risposta:** osservata il 5/11/2026 su **una risposta reale** di `GET /fdc/v1/foods/search?query=greek yogurt plain nonfat&dataType=Foundation,SR Legacy` (copia ridotta in `apps/web/src/features/foods/reference/fixtures/`): radice `{totalHits, foods[]}`, ogni voce con `fdcId` (numero), `description`, `dataType`, `foodNutrients[]` con `nutrientId`, `nutrientName`, `nutrientNumber` (**stringa**), `unitName` (maiuscolo per KCAL/G/MG, ma «kJ» misto), `value`. Esempio reale per 100 g (fdcId 330137, Foundation, «Yogurt, Greek, plain, nonfat»): 61 kcal, proteine 10,3 g, carboidrati 3,64 g (non corretti: la fibra non c'è), grassi 0,37 g, zuccheri 3,27 g, saturi 0,108 g, sodio 36 mg; fibre assenti. Test a mano in `reference/usda.test.ts`.
- **Rilettura delle schede già salvate (SNW-2904, 25/12/2026):** `GET /fdc/v1/foods?fdcIds=…&nutrients=205,291&format=abridged`, fino a 20 schede per richiesta. Si propone solo per alimenti per 100 g, letti fino al 24/12/2026, con carboidrati e fibra salvati sopra 0. Il valore salvato si corregge **solo se è quello della scheda con la fibra dentro** (±0,01 g); se è già netto, se è diverso (l'ha scritto la persona) o se la scheda non dà la fibra, non si tocca. Niente si scrive senza conferma; «Annulla» ridà i valori di prima.
- **Stato di verifica:** guida ufficiale e specifica dell'API (`fdc_api.yaml` 1.0.0) lette il 25/12/2026: forma delle risposte, 20 schede per richiesta, 1000 richieste/ora con chiave propria, DEMO_KEY 30/ora. La **risposta reale** di `/foods` per id non è stata osservata (DEMO_KEY al limite, 429): il lettore accetta le due forme della specifica e quella della ricerca; da confermare con una chiave (SNW-6201).
- **Open Food Facts, etichette USA (SNW-2901, 25/12/2026):** fonte, il codice e la documentazione ufficiali ([openfoodfacts-server](https://github.com/openfoodfacts/openfoodfacts-server), `taxonomies/nutrients.txt`, `product_nutrition.yaml`, `Food.pm`, **P**): `carbohydrates` è **senza** fibra, `carbohydrates-total` è il totale di USA e Canada **con** la fibra. Il secondo campo esiste dal 15/4/2025 e i prodotti americani di prima non sono stati migrati: possono avere il totale nel primo campo o la stessa cifra in entrambi (visto su prodotti pubblici).
  - Totale e netto diversi (netto più basso di oltre 0,1 g): vale il netto. Totale solo, o cifra uguale nei due: **netto = totale − fibra**, dichiarato. Fibra assente, maggiore del totale o incompatibile con gli zuccheri: non si sottrae nulla e si dichiara «carboidrati netti non noti». Fibra 0: il totale è già il netto.
  - Solo `carbohydrates` e prodotto venduto **soltanto** in USA, Canada, Hong Kong o Giappone (le tabelle di OFF con il totale): il numero non cambia e si dichiara che può comprendere la fibra. Il paese da solo non basta per sottrarre: fra i prodotti visti uno, con codice tedesco, era già netto.
  - Vettori a mano: etichetta da 38 g con 15 g di totali e 6 g di fibra → 39,474 − 15,789 = **23,684 g**/100 g; 73 − 10 = **63 g**.
  - Limite: il servizio di **ricerca** di OFF non restituisce il paese né (dal suo indice) il totale; un prodotto aperto da una ricerca può non avere l'avviso (SNW-6202). L'avviso sta nell'anteprima e nel modulo prima di salvare, non nell'alimento salvato.
- **Alternative scartate:** CIQUAL (ANSES, Francia): sito non raggiungibile (503) il 5/11/2026, condizioni di riuso non lette. CREA «Tabelle di composizione degli alimenti» (alimentinutrizione.it): risponde, ma **le condizioni di riuso non sono note**: non si usa finché non sono chiare (backlog SNW-721; è la fonte più vicina alla dieta italiana). Ricerca web di Gemini (`google_search`): quota esaurita (429) sulla chiave dell'utente e fonti non controllabili.
- **Controlli sulle stime dell'AI** (il tasto «Genera con IA Gemini», dove i numeri li scrive il modello): in codice, mai chiedendo al modello. Coerenza di **Atwater** (kcal ≈ 4·P + 4·C + 9·F + 2·fibre, fattori generali; tolleranza il maggiore fra ±20 kcal e ±15%), zuccheri ≤ carboidrati (+0,5 g di arrotondamento), saturi ≤ grassi (+0,5 g), sale ≤ 30 g/100 g; somma dei macro ≤ 100 g (già nel dominio). Una riga che non passa si mostra con avviso «incoerente» e parte **non selezionata**. Due modelli pinnati (`gemini-flash-lite-latest` con ragionamento minimo, `gemini-3.5-flash` con ragionamento basso, temperatura 0) rispondono in parallelo; dove entrambi danno un valore si usa il **valore intermedio** (la mediana di due è la media) e se differiscono per più del 15% **e** più di 10 kcal (1 g per i grammi, 0,5 g per il sale) la riga è «stime discordanti», con entrambi i valori e confidenza bassa. Soglie scelte da noi (non da letteratura): **stato S**, da validare con misure su alimenti noti (backlog SNW-724). Misure del coordinatore 5/11/2026 su tre generici: errore kcal 3%/0%/12% (lite) e 0%/4%/12% (3.5-flash).
- **Interruttore / versione:** v1 attiva dal 5/11/2026, carboidrati senza fibra dal 24/12/2026 (Open Food Facts dal 25/12/2026); il tasto Gemini e il tasto USDA sono indipendenti e nessuno applica da solo.
- **Rendiconto:** nessun numero salvato dell'utente cambia (record esistenti invariati: `reference` assente).

#### SCI-NU-04 — Vitamine e minerali: valori di riferimento europei (EFSA)
- **Regola:** per ognuno dei 18 micronutrienti si confronta l'apporto medio al giorno (dal diario) con il valore di riferimento EFSA per adulti dello stesso sesso. **PRI** = copre quasi tutti (97,5%); **AI** = apporto osservato come adeguato, usato quando il fabbisogno non si è potuto stabilire: è più debole e si dichiara. Essere sotto il riferimento **non è una carenza**: la carenza si vede con gli esami, non con un diario.
- **Valori (uomo / donna, al giorno):** calcio 950 mg (1000 a 18–24 anni) PRI · ferro 11 / 16 mg PRI (11 dopo la menopausa) · magnesio 350 / 300 mg AI · potassio 3500 mg AI · zinco 9,4–16,3 / 7,5–12,7 mg PRI (secondo i fitati, 300–1200 mg/d) · fosforo 550 mg AI · rame 1,6 / 1,3 mg AI · iodio 150 µg AI · selenio 70 µg AI · vitamina A 750 / 650 µg RE PRI · C 110 / 95 mg PRI · D 15 µg AI · E 13 / 11 mg AI · K 70 µg AI (fillochinone) · B2 1,6 mg PRI · B6 1,7 / 1,6 mg PRI · folati 330 µg DFE PRI · B12 4 µg AI.
- **Intervalli, non numeri inventati:** dove decide qualcosa che l'app non sa si mostra l'intervallo col motivo: zinco (fitati), ferro nelle donne dai 40 anni (menopausa; è l'età da cui lo strumento EFSA offre la riga), calcio se l'età nota sta a cavallo dei 25 anni.
- **Livelli massimi tollerabili (UL, da tutte le fonti):** calcio 2500 mg, zinco 25 mg, rame 5 mg, iodio 600 µg, selenio 255 µg, B6 12 mg, D 100 µg, E 300 mg. **Non** si segnalano magnesio (250 mg solo da integratori e aggiunte), vitamina A (3000 µg solo preformata) e folati (1000 µg solo acido folico), perché il diario non separa le forme; ferro: nessun UL (livello sicuro 40 mg/d, non usato).
- **Fonti (P):** EFSA, *Dietary Reference Values for nutrients — Summary report*, 2017 · [10.2903/sp.efsa.2017.e15121](https://doi.org/10.2903/sp.efsa.2017.e15121), letto nel PDF (tabelle 5, 7, 9, 11); dati dello strumento EFSA «DRV Finder» scaricati il 24/12/2026: le due fonti coincidono riga per riga. Il DOI dell'opinione di ogni nutriente è nel codice (`micronutrients.ts`) e nella schermata. UL: EFSA, tabella riassuntiva dei livelli tollerabili, e opinioni selenio 2023 ([10.2903/j.efsa.2023.7704](https://doi.org/10.2903/j.efsa.2023.7704)), B6 2023 ([10.2903/j.efsa.2023.8006](https://doi.org/10.2903/j.efsa.2023.8006)), D 2023 ([10.2903/j.efsa.2023.8145](https://doi.org/10.2903/j.efsa.2023.8145)), E 2024 ([10.2903/j.efsa.2024.8953](https://doi.org/10.2903/j.efsa.2024.8953)).
- **Popolazione e limiti:** adulti sani ≥ 18 anni. **Non** per minori, gravidanza e allattamento (la funzione rifiuta sotto i 18 anni; la schermata lo dice). Nessun aggiustamento per atleti: nessuna fonte con un fabbisogno numerico per atleti è stata adottata. Il diario sottostima, le tabelle sono medie; la vitamina D viene soprattutto dal sole, che l'app non vede. Gli integratori registrati hanno la dose in testo libero e **non** sono contati.
- **Dati degli alimenti, mai stimati dall'AI:** tre provenienze per ogni singolo valore: etichetta (scritta dalla persona, vince sempre), Open Food Facts, scheda USDA. Un dato assente è **sconosciuto**, mai 0.
  - *Open Food Facts*: i campi `*_100g` dei micronutrienti sono in **grammi** (osservato su risposte reali del 24/12/2026: calcio 0,12 g; vitamina D 7,5e-07 g), convertiti in mg/µg. I folati dei prodotti fortificati possono essere acido folico: il valore stampato sottostima i DFE.
  - *USDA*: codici (`nutrient_nbr`) letti nel file ufficiale `nutrient.csv` di SR Legacy (fdc.nal.usda.gov, scaricato il 24/12/2026): Ca 301, Fe 303, Mg 304, P 305, K 306, Zn 309, Cu 312, I 314, Se 317, C 401, B2 405, B6 415, B12 418, D 328 (µg, non 324 in UI), E 323, K 430, folati DFE 435. Vitamina A: gli USA usano RAE (÷ 12 e ÷ 24), EFSA RE: si ricalcola **RE = retinolo (319) + β-carotene (321) ÷ 6 + (α-carotene 322 + β-criptoxantina 334) ÷ 12**, solo se retinolo e β-carotene ci sono. Vettori a mano su schede reali: carota cruda 8285 e 3477 µg → **1670,58 µg RE** (835 RAE); uovo crudo 160 e 9 → **160,75**.
- **Copertura:** quota dell'energia mangiata che viene da alimenti con quel dato. Sotto l'**80%** (scelta di ingegneria, dichiarata a schermo) un valore sotto il riferimento non riceve giudizio: «dati insufficienti». Sopra il riferimento il giudizio vale comunque, perché ciò che è noto è un limite inferiore.
- **Alternative scartate:** LARN (SINU): testo a pagamento, non letto; DRI statunitensi: popolazione e definizioni diverse (RAE); «Valori nutritivi di riferimento» delle etichette (Reg. UE 1169/2011): un solo numero per tutti, pensato per l'etichetta.
- **Stato:** **P**. **Provenance:** apporto e riferimento `derived`. **Versione:** v1 dal 24/12/2026; si spegne togliendo la rotta `/meals/micros`.

#### SCI-NU-05 — Nutrizione per allenamenti e gare lunghe (fueling)
- **Regola (sempre intervalli, come nelle fonti):**
  - *Prima* (sessioni > 90 min): **1–4 g/kg** di carboidrati nelle 1–4 ore prima.
  - *Durante*: fino a 60 min nessun bisogno (sciacquo o piccole quantità negli sforzi intensi); **30–60 g/h** oltre 60 min e fino a 2,5 h; **60–90 g/h** oltre 2,5 h, con glucosio e fruttosio insieme sopra i 60 g/h, solo se provato in allenamento. Non dipende dal peso.
  - *Bere*: **400–800 ml/h** come punto di partenza, poi secondo sete e sudore. *Sodio*: **300–600 mg/h** oltre le 2 ore o se si suda molto.
  - *Dopo*: proteine **0,25–0,40 g/kg**; carboidrati **1,0–1,2 g/kg/h** solo se un'altra sessione impegnativa inizia entro 4 ore. Liquidi: **150% del peso perso** (1 kg = 1 l).
- **Fonti (da PubMed; P = testo integrale letto):**
  - Jeukendrup A. *Sports Med* 2014;44 Suppl 1:S25–33. PMID 24791914 · [10.1007/s40279-014-0148-z](https://doi.org/10.1007/s40279-014-0148-z), **P**: un solo carboidrato fino a circa 60 g/h, circa 90 g/h con carboidrati a trasporto multiplo negli sforzi molto lunghi; indipendente dal peso; da ridurre a bassa intensità; allenare l'intestino.
  - Kerksick CM et al. ISSN, *J Int Soc Sports Nutr* 2017;14:33. PMID 28919842 · [10.1186/s12970-017-0189-4](https://doi.org/10.1186/s12970-017-0189-4), **P**: 30–60 g/h oltre 60–70 min; 1–4 g/kg nelle ore prima di sforzi > 90 min; recupero rapido (< 4 h) 1,2 g/kg/h; proteine 0,25–0,40 g/kg.
  - Vitale K, Getzin A. *Nutrients* 2019;11:1289. PMID 31181616 · [10.3390/nu11061289](https://doi.org/10.3390/nu11061289), **P** (revisione narrativa): 30–60 g/h (1–2,5 h), 60–70 e fino a 90 g/h (> 2,5 h); 400–800 ml/h; sodio 300–600 mg/h con sudorazione > 1,2 l/h, sudore salato o oltre 2 h; 150% dei liquidi persi; 1,0–1,2 g/kg/h dopo.
  - Burke LM et al. *J Sports Sci* 2011;29 Suppl 1:S17–27. PMID 21660838 · [10.1080/02640414.2011.585473](https://doi.org/10.1080/02640414.2011.585473), A: 30–60 g/h, fino a 90 g/h oltre 2,5 h.
  - Tiller NB et al. ISSN ultramaratona, 2019;16:50. PMID 31699159 · [10.1186/s12970-019-0312-9](https://doi.org/10.1186/s12970-019-0312-9), **P**: nelle ultramaratone 30–50 g/h e 450–750 ml/h. **Le fonti divergono** (60–90 contro 30–50 g/h): la schermata lo dice per le sessioni oltre 2,5 h.
- **Popolazione e limiti:** adulti allenati, per lo più ciclisti e corridori uomini; tolleranza intestinale molto variabile; a bassa intensità serve meno, ma le fonti non danno un numero (si dice a parole). Bere più di quanto si suda è pericoloso (iponatriemia). Non per chi ha diabete o malattie renali o cardiache senza il medico.
- **Alternative scartate:** 120 g/h (SNW-041): mai proposto, evidenza su pochi atleti d'élite; fasce giornaliere per carico: restano in sospeso (sotto); idratazione a formula fissa sul peso: nessuna fonte adottata.
- **Stato:** **P**. **Provenance:** `derived`. **Versione:** v1 dal 24/12/2026.
- **Vettore:** 70 kg, 180 min, altra sessione entro 4 h → prima 70–280 g; 60–90 g/h = 180–270 g; 400–800 ml/h; 300–600 mg/h; dopo 17,5–28 g di proteine e 70–84 g/h di carboidrati. 1,2 kg persi → 1800 ml.

#### SCI-NU-06 — Integratori con prove di efficacia sulla prestazione
- **Regola:** si mostrano solo i cinque per cui il consensus del CIO trova buone prove di un effetto diretto, con la dose del consensus portata al peso: caffeina **3–6 mg/kg** ~60 min prima; creatina monoidrato **3–5 g/d** (carico facoltativo ~20 g/d in 4 dosi per 5–7 giorni); nitrati **310–560 mg** 2–3 h prima; beta-alanina **~65 mg/kg/d** divisi in dosi da 0,8–1,6 g ogni 3–4 h per 10–12 settimane; bicarbonato di sodio **0,2–0,4 g/kg** 60–150 min prima. L'app **non consiglia** di prenderli: informa.
- **Fonti:** Maughan RJ et al. *Br J Sports Med* 2018;52:439–55. PMID 29540367 · [10.1136/bjsports-2018-099027](https://doi.org/10.1136/bjsports-2018-099027), **P** (da PubMed Central). Sicurezza della caffeina: EFSA, *Scientific Opinion on the safety of caffeine*, 2015 · [10.2903/j.efsa.2015.4102](https://doi.org/10.2903/j.efsa.2015.4102), letta nella pagina ufficiale EFSA sulla caffeina (il testo dell'opinione risponde 403): **200 mg** in una volta (~3 mg/kg) e **400 mg** al giorno non destano preoccupazione negli adulti sani; in gravidanza 200 mg/d; 100 mg vicino al sonno possono disturbarlo. L'estremo alto della dose ergogenica supera questi valori: la schermata lo segnala.
- **Limiti:** risposta individuale; disturbi gastrointestinali frequenti col bicarbonato, formicolio con la beta-alanina, +1–2 kg col carico di creatina; rischio di **contaminazione** e doping: preferire lotti certificati.
- **Alternative scartate:** integratori con prove deboli o contrastanti: non elencati.
- **Stato:** **P** (caffeina-sicurezza: pagina ufficiale EFSA). **Provenance:** `derived`. **Versione:** v1 dal 24/12/2026.
- **Vettore:** 70 kg → caffeina 210–420 mg; beta-alanina 4,55 g/d; bicarbonato 14–28 g.

#### SCI-NU-07 — Densità di un alimento in ml dalla scheda USDA (SNW-2515)
- **Regola:** un alimento misurato in ml riceve i micronutrienti USDA (per 100 g) convertiti per 100 ml: **valore/100 ml = valore/100 g × densità**, con **densità (g/ml) = peso in grammi ÷ (quantità × millilitri dell'unità)** presa dalle porzioni *della stessa scheda* USDA (tazza, oncia liquida, cucchiaio, cucchiaino, ml; «cup, chopped» o «slice» non contano). Guida la porzione di volume maggiore (arrotondamento minore); se un'altra porzione si discosta di più del **5%** la scheda è ambigua e la densità è **n.d.**: nessun valore inserito, mai una densità tipica inventata o presa dall'AI. Fuori da 0,2–3 g/ml è n.d. (lettura sbagliata).
- **Costanti:** tazza USA 236,5882365 ml; oncia liquida USA 29,5735295625 ml (1 gal = 3,785411784 l per definizione, 128 fl oz); cucchiaio = 1/2 fl oz; cucchiaino = 1/6 fl oz.
- **Fonte (P, dati primari):** file ufficiale `food_portion.csv` di USDA FoodData Central, SR Legacy (FoodData_Central_sr_legacy_food_csv_2018-04.zip, fdc.nal.usda.gov, scaricato e letto il 24/12/2026). Che la tazza sia USA e non da 240 ml lo mostra il dato: latte intero (fdcId 171265) 244 g/tazza, 30,5 g/fl oz, 15 g/cucchiaio.
- **Vettori a mano (due strade):** latte intero 244 ÷ 236,5882 = **1,0313 g/ml**, con 30,5 ÷ 29,5735 = 1,0313 e 15 ÷ 14,7868 = 1,0144 (scarto 1,6% < 5%); olio d'oliva (171413) 216 ÷ 236,5882 = **0,9130**; succo d'arancia (169098) 248 ÷ 236,5882 = 1,0482 e 31 ÷ 29,5735 = 1,0482. Calcio 113 mg/100 g × 1,0313 = **116,5 mg/100 ml**. Test: `usda.test.ts`, `Micros.test.tsx`.
- **Popolazione e limiti:** vale per liquidi e semiliquidi omogenei; l'errore è quello della pesata di porzione di USDA (arrotondata al grammo). Un record Foundation può non avere porzioni di volume (allora n.d.). **Non verificato dal vivo:** la forma esatta di `foodPortions` nella risposta di `GET /fdc/v1/food/{fdcId}` (DEMO_KEY al limite, 429): il codice legge in modo difensivo `amount`, `gramWeight`, `modifier`, `portionDescription` e `measureUnit.name`; se la forma fosse diversa il risultato è n.d., mai un valore sbagliato. Da confermare con una chiave vera.
- **Alternative scartate:** tabella di densità tipiche (FAO/INFOODS): non letta, e sarebbe un valore non del record; stima dell'AI: vietata. **Stato:** **P** (dati), forma della risposta **non verificata**. **Provenance:** `reference` (letto da USDA, derivato). **Versione:** v1 dal 24/12/2026; si spegne togliendo la ricerca USDA dagli alimenti in ml.

### Allenamento

#### SCI-TR-01 — Domini e zone di intensità per la corsa
- **Modello:** tre domini (moderato / pesante / severo), delimitati da **soglie sub-massimali**.
  - Il confine moderato–pesante è il primo valore disponibile tra LT1, VT1 e GET.
  - Il confine pesante–severo è la velocità critica (CS, SCI-TR-02).
- **Origine delle soglie:** le soglie vengono, in ordine, da:
  1. valori impostati dall'utente o letti da intervals.icu (misurati);
  2. CS dai dati di allenamento.
- **Fonte:** Jamnick NA et al. *Sports Med* 2020;50:1729–56. PMID 32729096 · [10.1007/s40279-020-01322-8](https://doi.org/10.1007/s40279-020-01322-8), A. Le percentuali fisse di massimi (%FCmax, %VO₂max) hanno poca validità per delimitare i domini. LT1, GET e VT1 sono supportate per moderato–pesante; solo CP e CS per pesante–severo.
- **Distribuzione:** solo come informazione; nessun target imposto. Seiler 2010 (PMID 20861519 · [10.1123/ijspp.5.3.276](https://doi.org/10.1123/ijspp.5.3.276), A) è descrittivo: negli atleti d'élite circa 80% delle sedute a bassa intensità e 20% ad alta.
- **Alternativa scartata:** zone a %FCmax o %FC di riserva (Jamnick) e zone VDOT (fonte non indicizzata).
- **Stato:** **A**.
- **Provenance:** `measured` se la soglia è inserita o importata; `derived` se viene dalla CS.

#### SCI-TR-02 — Velocità critica (CS) e D′
- **Equazione:** regressione lineare distanza–tempo sui migliori sforzi: `D = CS · t + D′`. CS (m/s) è la pendenza, D′ (m) l'intercetta.
- **Dati in ingresso:** migliori tempi da allenamenti o gare su almeno tre distanze **diverse fra 400 e 5000 m**, il dominio dello studio (vincolo nel codice dal 24/12/2026; due nomi della stessa distanza contano una volta, col tempo migliore). Di preferenza **400, 800 e 5000 m**, la combinazione più predittiva nello studio.
- **Fonte:** Smyth B, Muniz-Pumares D. *Med Sci Sports Exerc* 2020;52:2637–45. PMID 32472926 · [10.1249/MSS.0000000000002412](https://doi.org/10.1249/MSS.0000000000002412), **P** (PMC7664951, riletto il 24/12/2026). In più di 25 000 runner amatoriali la relazione distanza–tempo è lineare (R² 0,9999). La CS predice la maratona con errore del 7,7%. Si corre la maratona all'84,8% ± 13,6% della CS, e chi passa la mezza oltre il 94% della CS rallenta di più del 25%. Concetto: Jones & Vanhatalo 2017 (PMID 28332113 · [10.1007/s40279-017-0688-0](https://doi.org/10.1007/s40279-017-0688-0), A).
- **Limiti:** gli sforzi devono essere massimali. Il dislivello va corretto: nello studio il passo è aggiustato per la pendenza; in Sinew si usa il passo aggiustato di intervals.icu se disponibile, altrimenti si segnala.
  - Le gare più lunghe di 5 km si corrono sotto la CS: nella retta abbassano la pendenza. Con il vettore qui sotto, aggiungere 10 km in 42:00 e una mezza in 1:35:00 porterebbe il passo critico da 4:05 a 4:32 /km.
  - Nello studio gli sforzi vengono dalle **16 settimane** prima della gara: se i tuoi sono più distanti l'app lo dice (non li scarta).
  - D′ è molto meno affidabile della CS (coefficiente di variazione circa 15–19% contro circa 1%).
  - Durata, numero e recupero degli sforzi spostano il risultato: Muniz-Pumares D et al. *J Strength Cond Res* 2019;33:584–96. PMID 30531413 · [10.1519/JSC.0000000000002977](https://doi.org/10.1519/JSC.0000000000002977), A.
- **Stato:** **P** (24/12/2026).
- **Provenance:** `derived`.
- **Vettore:** (75 s, 400 m), (165 s, 800 m), (1200 s, 5000 m) → CS **4,0759931 m/s**, D′ **110,190 m**.

#### SCI-TR-03 — Previsione del tempo di gara (fino alla mezza maratona) — **RIMOSSA, non più usata (24/12/2026)**
- **Stato di attivazione:** rimossa insieme al modulo gara (decisione dell'utente 24/12/2026): `riegelPrediction` e `HALF_MARATHON_M` non sono più nel codice e nessuna schermata mostra una previsione di gara. La scheda sotto resta come **storia** dei coefficienti (l'ultima versione valida è quella corretta il 24/12/2026: distanze ≥ 3 km); non si riattiva senza una nuova decisione.
- **Equazione (Riegel, come riportata e validata da Vickers 2016):** `T₂ = T₁ · (D₂/D₁)^k`, con **k = 1,07**. Si mostra anche l'intervallo con k = 1,06–1,08.
- **Fonte:** Vickers AJ, Vertosick EA. *BMC Sports Sci Med Rehabil* 2016;8:26. PMID 27570626 · [10.1186/s13102-016-0052-y](https://doi.org/10.1186/s13102-016-0052-y), P. Su 2303 runner amatoriali la formula è **ben calibrata fino alla mezza maratona** (calibrazione verificata per 10 km e mezza) e **sottostima la maratona**: circa metà dei runner risulta almeno 10 minuti più lenta del previsto.
- **Limiti:** si applica solo per D₂ ≤ 21,0975 km e, dal 24/12/2026, per distanze (nota e obiettivo) **≥ 3 km**: la gara più corta dello studio è 5 km, quindi 3–5 km è un'**estrapolazione dichiarata** (scelta nostra) e sotto non si mostra nessun numero. Per la maratona la previsione **non si mostra** come numero singolo (vedi «in sospeso»). L'articolo originale (Riegel PS, *Am Sci* 1981;69:285–90, PMID 7235349) è indicizzato ma senza abstract: la formula entra tramite Vickers.
- **Stato:** **P** (testo PMC).
- **Provenance:** `derived`.
- **Vettore:** 10 km in 45:00 → mezza maratona **100,032 min** (k 1,06: 99,288; k 1,08: 100,782).

#### SCI-TR-04 — Massimali (1RM)
- **Regola V1:** si registrano i **massimali misurati per numero di ripetizioni** (1RM, 3RM, 5RM… e, nel calisthenics, il carico totale = zavorra + peso corporeo). Sono misure (`measured`) e non c'è conversione automatica in 1RM stimato.
- **Perché:** il riferimento migliore è la meta-regressione di Nuzzo JL et al. *Sports Med* 2024;54:303–21. PMID 37792272 · [10.1007/s40279-023-01937-7](https://doi.org/10.1007/s40279-023-01937-7), P: 269 studi e circa 7000 persone.
  - La tabella completa delle ripetizioni per percentuale di 1RM è in figura e sull'OSF, non leggibile qui.
  - Dal testo si ricavano solo punti isolati: circa 5 ripetizioni al 90% e circa 15 al 70% (modello generale); deviazione standard tra individui di 2,51 ripetizioni all'80% e di 4,36 al 60%; panca 8,8 all'80% e 14,1 al 70%; pressa 13,1 e 19,0.
  - La variabilità tra individui è grande, quindi un e1RM a numero singolo prometterebbe una precisione che non esiste.
- **Alternativa scartata:** Reynolds 2006 (PMID 16937972 · [10.1519/R-15304.1](https://doi.org/10.1519/R-15304.1), A), con equazioni lineari da 5RM solo per panca e pressa, non generalizzabili al calisthenics. Epley e Brzycki: fonti non indicizzate.

#### SCI-TR-05 — Progressione del carico (doppia progressione con controllo dello sforzo)
- **Regola:** si lavora in un intervallo di ripetizioni (predefinito 6–10). Finché la serie più debole dell'ultima seduta è sotto il massimo dell'intervallo il carico **non** cambia e l'obiettivo è **una ripetizione in più** (mai sotto il minimo). Quando **tutte** le serie fatte raggiungono il massimo, il carico sale del **2–10 %**: 2 % arrotondato per eccesso al passo dei dischi (predefinito 2 kg, regolabile; almeno un passo) e le ripetizioni ripartono dal minimo. Se un solo passo supera il 10 % del carico (carichi leggeri) non si propone un aumento: si ripete la seduta. Senza carico (corpo libero) si continua ad aggiungere ripetizioni.
- **Sforzo:** se l'ultima serie registrata è a **RIR 0** (nessuna ripetizione di riserva) il massimo è stato raggiunto al limite: la regola dice «ripeti», non «sali». Se la serie non ha il RIR ma ha l'**RPE**, vale **RPE 10 = RIR 0** (stessa scala di Zourdos 2016, RPE = 10 − RIR); un RPE inferiore o assente non dice nulla, e un RIR registrato prevale sull'RPE (24/12/2026, V1.2). Lo sforzo può solo **trattenere** un aumento, non causarlo, e la regola **non abbassa mai** il carico da sola.
- **Fonti:** ACSM, *Med Sci Sports Exerc* 2009;41:687–708. PMID 19204579 · [10.1249/MSS.0b013e3181915670](https://doi.org/10.1249/MSS.0b013e3181915670), **A** (abstract letto il 24/12/2026): «a 2–10% increase in load be applied when the individual can perform the current workload for one to two repetitions over the desired number»; 1–12 RM nei praticanti avanzati, 6–12 RM per l'ipertrofia. Zourdos MC et al. *J Strength Cond Res* 2016;30:267–75. PMID 26049792 · [10.1519/JSC.0000000000001049](https://doi.org/10.1519/JSC.0000000000001049), **A**: la scala RPE basata sulle ripetizioni in riserva (RPE 10 = 0 RIR) correla con la velocità (r −0,88 / −0,77) ed è un modo pratico di regolare il carico del giorno.
- **Limiti:** la «doppia progressione» come schema è una pratica codificata, **non** un protocollo validato in studi comparativi; ciò che l'evidenza sostiene è l'aumento percentuale quando si supera l'obiettivo di 1–2 ripetizioni (ACSM) e che il RIR dichiarato è una misura soggettiva (più precisa negli esperti, Zourdos). Nessun numero di 1RM viene stimato (SCI-TR-04). Il passo e l'intervallo sono impostazioni dell'utente, non verità fisiologiche.
- **Stato:** **A** (abstract). Interruttore: la proposta è sempre solo un suggerimento, mai scritta nel piano da sola. Mostrata anche nella pagina pre-avvio della sessione e nella pagina del programma, con **la stessa funzione** (`nextTimeFor`): accanto al carico previsto dallo script, con l'intervallo predefinito 6–10 e passo 2 kg (si cambiano nella pagina dell'esercizio).
- **Provenance:** `derived` (dalle serie registrate).
- **Vettore:** 100 kg, tutte le serie a 10 ripetizioni, passo 2 kg → 2 % = 2,0 kg → **102 kg**, ripetizioni 6. Con 60 kg e passo 2,5 kg → 2 % = 1,2 kg → un passo → **62,5 kg**. Con 10 kg e passo 2 kg un passo vale il 20 % → «ripeti».

#### SCI-TR-06 — Periodizzazione e mesocicli (V1.8, letta 25/12/2026): **nessuna regola automatica entra**
- **Fonti (PubMed, abstract letti, stato A):** Moesgaard 2022, meta-analisi di 35 studi a volume equiparato (PMID 35044672, [10.1007/s40279-021-01636-1](https://doi.org/10.1007/s40279-021-01636-1)): forza 1RM a favore del periodizzato (ES 0,31; IC 95% 0,04–0,57), ipertrofia senza differenza (ES 0,13; IC −0,10–0,36); ondulato meglio del lineare per la forza solo negli allenati (ES 0,61; IC 0,00–1,22, al limite). Williams 2017 (PMID 28497285, [10.1007/s40279-017-0734-y](https://doi.org/10.1007/s40279-017-0734-y)): ES 0,43 su 18 studi. Mølmen 2019, periodizzazione a blocchi nella resistenza (PMID 31802956, [10.2147/OAJSM.S180408](https://doi.org/10.2147/OAJSM.S180408)): effetti piccoli su VO₂max (SMD 0,40; IC 0,02–0,79) e Wmax (0,28; 0,01–0,54), **qualità metodologica bassa (PEDro medio 3,7/10)**. Casado 2022, fondisti d'élite (PMID 35418513, [10.1123/ijspp.2021-0435](https://doi.org/10.1123/ijspp.2021-0435)): descrive ciò che fanno gli atleti, non dimostra che sia meglio.
- **Cosa si può dire:** per la forza, variare volume e intensità sembra aiutare un poco; per l'ipertrofia no; per la resistenza l'evidenza sui blocchi è debole. Nessuna fonte letta dà una durata ottimale dei mesocicli né una sequenza valida per un atleta ibrido.
- **Decisione:** **respinti** generazione automatica di blocchi, durate, carichi per fase, «fase consigliata», punteggi di forma. **Ammissibile (non fatto in V1.8, backlog SNW-4104):** solo blocchi *descrittivi* con nome e date scelti dall'utente (nessun numero derivato, nessun consiglio), come nota di pianificazione.
- **Limiti:** abstract soltanto; studi per lo più su non atleti o gruppi omogenei; nessun dato su atleti ibridi.

#### SCI-TR-07 — Carico interno della seduta (session-RPE) e carico della settimana
- **Equazione:** `carico (UA) = RPE × durata (min)`. Il carico della settimana è la **somma** dei carichi delle sedute da lunedì a domenica. UA = unità arbitrarie: il numero non è un'energia né una distanza e vale solo nel confronto con sé stessi.
- **RPE:** scala CR-10 modificata da Foster (Haddad 2017, tabella 1): 0 riposo, 1 molto molto facile, 2 facile, 3 moderato, 4 abbastanza duro, 5 duro, 7 molto duro, 10 massimale; 6, 8 e 9 non hanno una descrizione. Risponde a «Com'è stato l'allenamento?» e riguarda **tutta** la seduta, non l'ultima serie. In Sinew si accettano gli interi **1–10** (scelta nostra: lo 0 vuol dire riposo, e una seduta fatta non lo è).
- **Durata:** quella della seduta registrata. Per l'allenamento guidato è il tempo attivo, recuperi compresi e senza le pause messe a mano (scelta nostra). Per le sedute lette da intervals.icu è la durata che dà il servizio. Oltre 24 ore la seduta non ha un carico (limite di plausibilità nostro).
- **Dato assente:** senza RPE la seduta **non ha un carico** (mai 0). Una settimana in cui manca lo sforzo di qualche seduta è **parziale**: si mostra la somma delle altre e si dice quante mancano. Una settimana senza sedute registrate non vale 0: non si sa se è stata di riposo o non registrata.
- **Confronto:** media aritmetica del carico nelle **4 settimane prima**, contando solo quelle complete (almeno una seduta, tutte con lo sforzo) e dicendo quante sono. Il confronto è solo **descrittivo**: nessuna percentuale, nessun rapporto, nessuna soglia, nessun colore di allarme, nessun consiglio. Il numero 4 è una scelta di presentazione, non un valore fisiologico.
- **Fonti (lette su PubMed il 25/12/2026):**
  - Haddad M et al. *Front Neurosci* 2017;11:612. PMID 29163016 · [10.3389/fnins.2017.00612](https://doi.org/10.3389/fnins.2017.00612), **P** (testo integrale PMC5673663): equazione, scala, esempio numerico e 36 studi di validità.
  - Foster C et al. *J Strength Cond Res* 2001;15:109–15. PMID 11708692 (nessun DOI in PubMed), **A**: il metodo originale, confrontato con un punteggio dalla frequenza cardiaca in ciclismo e pallacanestro.
  - Day ML et al. *J Strength Cond Res* 2004;18:353–8. PMID 15142026 · [10.1519/R-13113.1](https://doi.org/10.1519/R-13113.1), **A**: allenamento con i pesi, 19 persone, RPE chiesto 30 minuti dopo la fine, ICC 0,88.
- **Popolazione:** uomini e donne, dai bambini agli adulti e di vari livelli, in ciclismo, nuoto, canottaggio, sport di squadra e di combattimento, pesi. La tabella di Haddad non elenca la corsa come sport a sé, e nessuno studio letto riguarda un atleta ibrido che somma sport diversi.
- **Errore:** non esiste un riferimento diretto del carico interno. L'accordo si misura come correlazione con i punteggi dalla frequenza cardiaca (TRIMP) ed è **molto variabile**: spesso r 0,5–0,9, ma 0,25–0,52 nelle sedute di forza del calcio femminile e non significativo in alcuni lavori intermittenti (Haddad 2017, tabella 2). Nello sci di fondo r 0,70 a bassa intensità e 0,31 ad alta (Yang S et al. *Front Neurosci* 2024;18:1341972. PMID 38846717 · [10.3389/fnins.2024.1341972](https://doi.org/10.3389/fnins.2024.1341972), A). In valore assoluto il punteggio è più alto di quello dalla frequenza cardiaca (Foster 2001).
- **Limiti:**
  - È una percezione: cambia con caldo, quota, caffeina, musica, compagnia, esperienza (Haddad 2017).
  - La scala tradotta perde un po' di affidabilità (stessa fonte, sul francese); le parole italiane sono una nostra traduzione, non validata.
  - Un'ora facile e venti minuti durissimi possono dare lo stesso numero: il carico non dice come è fatto l'allenamento.
  - Sommare forza e corsa è comodo ma non è stato validato su un atleta ibrido.
- **Evidenza contestata, dichiarata:** il rapporto fra carico acuto e cronico (ACWR) **non entra**. Non ci sono prove che gestirlo riduca gli infortuni e il rapporto introduce artefatti statistici: Impellizzeri 2020 (PMID 32502973 · [10.1123/ijspp.2019-0864](https://doi.org/10.1123/ijspp.2019-0864), A) e Wang 2020 (PMID 32125672 · [10.1007/s40279-020-01280-1](https://doi.org/10.1007/s40279-020-01280-1), A). In uno studio randomizzato su 34 squadre giovanili di calcio (482 atleti) pianificare con l'ACWR non ha ridotto i problemi di salute: rischio relativo 1,01, IC 95% 0,91–1,12 (Dalen-Lorentsen 2021, PMID 33036995 · [10.1136/bjsports-2020-103003](https://doi.org/10.1136/bjsports-2020-103003), A). Il comitato olimpico lo aveva raccomandato (riportato da Wang 2020): la controversia esiste, noi non lo usiamo. **Nessun avviso di infortunio.**
- **Alternative scartate:** TRIMP di Banister, Edwards e Lucia (servono la frequenza cardiaca di tutta la seduta, quella massima o le soglie, e non descrivono la forza); monotonia e strain di Foster (25 atleti osservati, vedi «Non adottate»); RPE medio delle singole serie (è un'altra domanda e manca nella corsa).
- **Stato:** **P** per l'equazione. **Versione** 1, **attiva dal 25/12/2026**. Interruttore `TRAINING_LOAD_SWITCHES["SCI-TR-07"]` (`apps/web/src/features/training/load.ts`): spento, spariscono i carichi ma lo sforzo registrato resta.
- **Provenance:** `estimated` (lo sforzo è stimato dalla persona).
- **Vettore:** 87 min a RPE 4 → **348 UA** (esempio di Haddad 2017). Settimana con 87 min a 4, 52,5 min a 7 e 60 min senza RPE → **715,5 UA** su 2 sedute di 3. Settimane complete da 300, 420 e 600 UA e una parziale → media **440 UA** su 3 settimane.

### Benessere (sonno e variabilità cardiaca), solo descrittivo

> Due conteggi su ciò che è stato registrato. **Nessun punteggio**, nessuno stato di «recupero», nessuna diagnosi, nessun sonno stimato. Le fonti sono state cercate e lette (abstract) su PubMed il 24/12/2026.

#### SCI-WE-01 — Notti sotto le sette ore
- **Equazione:** `notti_brevi = numero di notti registrate con durata < 420 min`; si mostra sempre col denominatore `su N notti registrate`. Una notte senza durata è **ignota**: non entra né sopra né sotto.
- **Fonti della soglia:** Walsh NP et al. *Br J Sports Med* 2021 (consensus sul sonno negli atleti). PMID 33144349 · [10.1136/bjsports-2020-102025](https://doi.org/10.1136/bjsports-2020-102025), **A**: sonno breve abituale = «<7 hours/night». Hirshkowitz M et al. *Sleep Health* 2015;1:40–3. PMID 29073412 · [10.1016/j.sleh.2014.12.010](https://doi.org/10.1016/j.sleh.2014.12.010), **A**, e il rapporto finale 2015;1:233–43. PMID 29073398 · [10.1016/j.sleh.2015.10.004](https://doi.org/10.1016/j.sleh.2015.10.004), **A**: 7–9 ore raccomandate per giovani adulti e adulti (metodo RAND/UCLA, 18 esperti), 7–8 per gli anziani.
- **Popolazione:** adulti sani e atleti; non minorenni (8–10 ore per gli adolescenti) né chi ha un disturbo del sonno.
- **Errore:** la soglia è esatta, la durata no. Durata **scritta a mano**: contro actigrafia correlazione 0,47 e sovrastima di 1,2 h per chi dorme 5 h e 0,4 h per chi ne dorme 7 (669 adulti; Lauderdale DS et al. *Epidemiology* 2008. PMID 18854708 · [10.1097/EDE.0b013e318187a7b0](https://doi.org/10.1097/EDE.0b013e318187a7b0), **A**), quindi le notti brevi possono essere **di più** di quelle contate. Durata **da orologio**: contro polisonnografia sensibilità ≥ 0,93 ma specificità 0,18–0,54, cioè la veglia è spesso contata come sonno, e stadi incoerenti (34 adulti, 7 dispositivi; Chinoy ED et al. *Sleep* 2021. PMID 33378539 · [10.1093/sleep/zsaa291](https://doi.org/10.1093/sleep/zsaa291), **A**).
- **Limiti:** lo stesso consensus di Walsh avverte che 7–9 ore uguali per tutti è improbabile che sia l'ideale e chiede un approccio individuale: il conteggio è un **riferimento di popolazione**, non un giudizio sulla persona. Il confronto col periodo prima si mostra come due frazioni, senza differenza, perché i denominatori cambiano.
- **Alternative scartate:** «debito di sonno» in ore (serve il fabbisogno individuale, che non è misurabile qui); punteggio del sonno e stadi (Chinoy); Watson NF et al. *Sleep* 2015 (PMID 26039963 · [10.5665/sleep.4716](https://doi.org/10.5665/sleep.4716)): il numero non è nell'abstract e il testo non è leggibile, quindi non è citato come fonte della soglia.
- **Stato:** **A**. **Interruttore / versione:** v1 dal 24/12/2026, argomento `enabled` di `shortNights`, acceso in `WELLNESS_SWITCHES`. **Provenance:** `derived`.
- **Vettore:** 419, 420, 300, 480, 510 min → **2 su 5**.

#### SCI-WE-02 — Media della variabilità cardiaca (rMSSD)
- **Equazione:** `rMSSD_medio [ms] = exp( Σ ln(rMSSD_i) / n )`, cioè la media di ln rMSSD riportata in millisecondi (media geometrica). Solo con **almeno 3 registrazioni ogni 7 giorni**, altrimenti nessun numero.
- **Fonte:** Plews DJ et al. *Int J Sports Physiol Perform* 2014. PMID 24334285 · [10.1123/ijspp.2013-0455](https://doi.org/10.1123/ijspp.2013-0455), **A**: in triatleti allenati servono almeno 3 giorni a caso per settimana perché la media settimanale di ln rMSSD valga quella di tutti i giorni.
- **Popolazione:** triatleti allenati, misura al risveglio.
- **Errore e limiti:** **nessun «alta = bene»**: nella revisione di Plews DJ et al. *Sports Med* 2013. PMID 23852425 · [10.1007/s40279-013-0071-8](https://doi.org/10.1007/s40279-013-0071-8), **A**, negli atleti d'élite sia i cali sia gli aumenti accompagnano adattamenti negativi. La regola delle 3 registrazioni è verificata sulla **settimana**: per 4 e 12 settimane usiamo la stessa densità (**scelta nostra**, non dello studio). Vale solo per i valori dichiarati **rMSSD**: SDNN e «metodo non indicato» (come arrivano da intervals.icu) hanno solo la media aritmetica delle mattine registrate, in righe separate, mai convertiti né mescolati.
- **Alternative scartate:** soglia di variazione minima e coefficiente di variazione come segnale d'allarme (nessuna regola con coefficienti letta e validata per l'uso individuale); punteggi di prontezza (vedi «Non adottate»).
- **Stato:** **A**. **Interruttore / versione:** v1 dal 24/12/2026, argomento `enabled` di `meanRmssd`, acceso in `WELLNESS_SWITCHES`. **Provenance:** `derived`.
- **Vettore:** 40, 50, 80 ms → ∛160000 = **54,288 ms** (la media aritmetica sarebbe 56,667).

## Non adottate / in sospeso (backlog scientifico)
| Tema | Perché non entra ora | Per sbloccare |
|---|---|---|
| e1RM stimato con incertezza (Nuzzo 2024) | Tabella completa non leggibile (figura/OSF) | Leggere i dati OSF; poi e1RM con intervallo |
| Previsione maratona (Vickers modelli 1–2) | Formule nel file supplementare, non letto | Leggere il supplemento |
| Costo del cammino (Ludlow & Weyand 2017) | Equazione non nell'abstract | Testo primario |
| Fasce giornaliere di carboidrati per carico | Solo nei testi integrali (Burke 2011, ACSM 2016) | Testo primario (SNW-2510) |
| Soglia minima di grassi | Nessuna fonte numerica letta | Revisione dedicata |
| Partizione grasso/magro di Forbes con coefficienti | Coefficienti non leggibili | Testo di Forbes 1987 / Hall 2007 |
| Equazione piede–piede contro 4C (Jebb 2000) e coefficienti di Sun 2003 | Coefficienti non negli abstract, testi non in PMC (17/11/2026) | Testo primario (SNW-1241); se leggibile, Jebb 2000 sostituisce o affianca SCI-BC-03 |
| MET per le sessioni live di Sinew, sforzo dichiarato, codici in watt, altri sport | La tabella 2024 è importata (12/11/2026) per gli sport con nome; le sessioni live senza sport (script a mano, sedute precedenti al 26/12/2026) restano non contate, lo sforzo non si registra, la potenza non arriva | SNW-1091 (sforzo), SNW-1092 (watt), SNW-1093 (altri sport) |
| Correzione del dislivello per la corsa | SCI-EN-07 è in piano | Fonte primaria sul costo in salita/discesa (SNW-961) |
| EPOC (consumo dopo l'esercizio) | 6–15% del netto, evidenza eterogenea, forza poco chiara (LaForgia 2006) | Revisione dedicata; oggi dichiarato come limite |
| Fattore di attività (PAL) per il livello dichiarato del profilo | Il profilo conserva il livello solo come etichetta dichiarata; NEAT fissa per livello già scartata (SCI-EN-05) e nessuna tabella di fattori letta | Revisione dedicata (fonte primaria su PAL da acqua doppiamente marcata) prima di dare un numero al livello |
| kcal da FC | Non rivista | Revisione dedicata |
| Workout Score 1–100 (SNW-065…068, SNW-147) | Rivisto il 24/12/2026: nessuna fonte trovata su PubMed che validi un voto unico della seduta; i pesi sarebbero numeri inventati | Uno strumento pubblicato con equazione e validazione |
| Level, VDOT, percentili (SNW-150…152) | Rivisto il 24/12/2026: la ricerca su PubMed della validità di VDOT non ha dato risultati; servono tabelle normative per età e sesso leggibili | Fonte primaria con popolazione e tabelle |
| Batteria di energia | Il modello a due processi (Borbély AA et al. *J Sleep Res* 2016, PMID 26762182 · [10.1111/jsr.12371](https://doi.org/10.1111/jsr.12371), A) descrive la regolazione del sonno, non un'energia giornaliera da 0 a 100; già tolta dall'utente (decisione G3) | Non prevista |
| Punteggi di recupero o prontezza (SNW-069) | Algoritmi proprietari e diversi tra marche: Petek BJ et al. *J Am Coll Cardiol* 2023, PMID 37438010 · [10.1016/j.jacc.2023.04.054](https://doi.org/10.1016/j.jacc.2023.04.054), A; de Jager 2026, PMID 42467418 · [10.2196/84764](https://doi.org/10.2196/84764), A. Le misure soggettive seguono il carico meglio di quelle oggettive (Saw AE et al. *Br J Sports Med* 2016, PMID 26423706 · [10.1136/bjsports-2015-094758](https://doi.org/10.1136/bjsports-2015-094758), A): si mostrano quelle, senza sommarle | Un indice aperto, con equazione, validato su esiti |
| Rapporto carico acuto/cronico (ACWR) | Impellizzeri FM et al. *Int J Sports Physiol Perform* 2020, PMID 32502973 · [10.1123/ijspp.2019-0864](https://doi.org/10.1123/ijspp.2019-0864), A: nessuna prova a sostegno del suo uso | Non prevista |
| Monotonia e strain di Foster (SNW-148) | Poggiano su 25 atleti osservati (Foster C. *Med Sci Sports Exerc* 1998, PMID 9662690 · [10.1097/00005768-199807000-00023](https://doi.org/10.1097/00005768-199807000-00023), A). Il solo carico sRPE è **adottato** dal 25/12/2026: SCI-TR-07 | Non previste |
| Disponibilità energetica / REDs (SNW-043) | Mountjoy M et al. (CIO) *Br J Sports Med* 2023, PMID 37752011 · [10.1136/bjsports-2023-106994](https://doi.org/10.1136/bjsports-2023-106994), A: è una valutazione clinica; servono massa magra di riferimento e un medico. Un numero qui sembrerebbe una diagnosi | Decisione dell'utente e massa magra da metodo di riferimento |

### Meteo (V1.3)
| ID | Cosa | Metodo | Stato di verifica |
|---|---|---|---|
| SCI-WX-01 | Classe di pioggia oraria (`rainClass`) | mm/h: asciutto < 0,1; leggera ≤ 2,5; moderata 2,5–7,6; forte > 7,6 (classi del Glossary of Meteorology, AMS). Si usa la pioggia prevista per ora da Open-Meteo e la classe peggiore dell'allenamento. Limiti: è una previsione, non una misura; l'incertezza dei modelli è alta oltre 48 h | **Non letto dal testo primario** (24/12/2026: il glossario AMS ha bloccato l'accesso automatico; soglie dalla conoscenza dell'autore). Nessuna soglia è usata per decisioni: solo etichetta descrittiva. Backlog SNW-3424 |

Nessun numero fisiologico dell'utente cambia con la V1.3. Temperatura percepita, vento e raffiche sono riportati come li fornisce Open-Meteo (CC BY 4.0).

### Salute misurata (V1.7)
**SCI-UN-01 — Glucosio, da mg/dL a mmol/L** (versione 1, attiva dal 25/12/2026)
- **Equazione:** mmol/L = (mg/dL × 10) ÷ M, con M = **180,16 g/mol** (C6H12O6). Quindi 1 mmol/L = **18,016 mg/dL**; all'inverso si moltiplica. Codice: `convertGlucose` in `packages/domain/src/healthmeasure.ts`.
- **Fonti:** massa molare da PubChem, CID 5793 (scheda letta). Seconda strada, il fattore 0,0555 stampato negli articoli clinici (secondo PubMed): PMID 38315466 · [10.1001/jamainternmed.2023.7862](https://doi.org/10.1001/jamainternmed.2023.7862), PMID 34772496 · [10.1016/j.mayocp.2021.06.025](https://doi.org/10.1016/j.mayocp.2021.06.025), PMID 21911559 · [10.4065/mcp.2011.0267](https://doi.org/10.4065/mcp.2011.0267). Raccomandazione IFCC di esprimere il glucosio nel plasma in mmol/L: PMID 16120945 · [10.1373/clinchem.2005.051979](https://doi.org/10.1373/clinchem.2005.051979), PMID 17163827 · [10.1515/CCLM.2006.275](https://doi.org/10.1515/CCLM.2006.275).
- **Stato di verifica:** scheda PubChem letta; articoli **A** (solo abstract).
- **Prova numerica per due strade:** la conversione con la massa molare coincide a due decimali di mmol/L con la massa ricavata dai pesi atomici e con il fattore 0,0555 (`healthmeasure.test.ts`).
- **Dove si usa:** solo nel grafico della glicemia, quando ci sono misure scritte nell'altra unità; la schermata lo dichiara. Il dato salvato, gli elenchi e il confronto con l'intervallo restano nell'unità scritta. Interruttore: la scelta dell'unità sopra il grafico; se si usa sempre la stessa unità non converte nulla.
- **Limiti:** è un cambio di unità, senza errore fisiologico proprio. **Non** converte tra sangue intero e plasma (fattore IFCC 1,11): un glucometro e un laboratorio possono non essere confrontabili. Non vale per altri esami: i loro risultati non si convertono mai.
- **Valori accettati in scrittura** (massima 40–300 mmHg, minima 20–200, polso 20–250, glicemia 10–1100 mg/dL o 0,5–60 mmol/L): servono solo a fermare errori di battitura e unità scambiate, **non sono soglie cliniche** e non hanno una fonte.

**Classi della pressione (ESC/ACC/AHA): non adottate.** Sarebbero soglie nostre su dati dell'utente e i testi primari non sono stati letti. Sinew confronta solo con l'intervallo scritto dall'utente. Per sbloccare: decisione dell'utente e lettura dei testi (SNW-4000).

## Rendiconto «prima/dopo»

**25/12/2026 — Carboidrati senza fibra (SCI-NU-03) e proteine in deficit (SCI-NU-01):** le kcal non cambiano mai.
- **Nuovi alimenti da Open Food Facts con etichetta USA:** con il solo totale (73 g, fibra 10 g) prima i carboidrati risultavano **mancanti**, dopo **63 g**; con la stessa cifra nei due campi (39,47 g, fibra 15,79 g) **39,47 → 23,68 g**. Con il solo campo vecchio il numero resta uguale e compare un avviso. I prodotti europei non cambiano. **Gli alimenti già salvati da Open Food Facts non cambiano.**
- **Alimenti già salvati da USDA:** cambiano **solo se l'utente conferma** in `/foods/usda`. Esempi per 100 g: lenticchie **63,4 → 52,7 g**, ceci **62,95 → 50,75 g**. Dopo la conferma cambia anche il totale dei carboidrati dei giorni già registrati, dei piani e delle ricette che li usano (i totali si calcolano dall'alimento); la schermata lo dice prima.
- **Proteine:** solo documentazione, **nessun numero cambia** (l'app non mostra obiettivi proteici).

**25/12/2026 — Carico della seduta (SCI-TR-07):** funzione nuova, **nessun numero esistente cambia**. Prima lo sforzo della seduta non si poteva registrare; dopo, chi lo indica vede il carico della seduta e della settimana nel Registro. Chi non lo indica non vede nessun carico (mai 0). Fabbisogno, kcal delle sedute, massimali, zone e volume restano identici.
**25/12/2026 — V1.7 Salute misurata (SCI-UN-01):** numeri **nuovi** solo in `/progress/health` e nella scheda «Salute misurata» del Report: valori scritti dall'utente, media delle misure dello stesso giorno (solo nel grafico), conversione mg/dL ↔ mmol/L (solo nel grafico). **Non cambia** nessun numero esistente né alcun dato salvato.
**25/12/2026 — V1.3 Connected Athlete:** nessuna formula attiva cambia; nessun numero esistente dell'utente cambia. Nuovi, descrittivi: parziali al chilometro (interpolazione lineare su distanza e tempo del flusso), meteo, usura delle attrezzature (somma di distanze/durate delle sessioni collegate rispetto al limite dichiarato dall'utente).
**24/12/2026 — V1.4 Insights (SCI-WE-01, SCI-WE-02):** numeri **nuovi** solo nella schermata nuova `/progress/insights` (notti sotto 7 ore sulle notti registrate; media rMSSD con almeno 3 registrazioni ogni 7 giorni; medie e totali di periodo, che sono aritmetica su dati registrati). Le finestre finiscono **ieri** (solo giorni completi), quindi possono differire di poco dalle medie di Corpo, che comprendono oggi. **Non cambia** nessun numero esistente né alcun dato salvato.

**24/12/2026 — V1.1 Nutrition Intelligence (SCI-NU-04, SCI-NU-05, SCI-NU-06):** numeri **nuovi** in schermate nuove (Micronutrienti, Prima e durante lo sforzo, Integratori e prove). **Non cambia** nessun numero esistente: energia, macro, limiti, piano e proteine restano come prima.

**24/12/2026 — Revisione pre-1.0 (SCI-TR-02, SCI-TR-03, SCI-NU-03):** i coefficienti attivi non cambiano; si restringe il dominio di due formule e si corregge una definizione.
- **Velocità critica:** cambia solo per chi ha registrato migliori tempi sopra i 5 km o sotto i 400 m, che ora non entrano. Esempio (400 m 1:15, 800 m 2:45, 5 km 20:00, 10 km 42:00, mezza 1:35:00): passo critico **4:32 → 4:05 /km**. Chi non ha tre distanze fra 400 m e 5 km non vede più un numero.
- **Previsione gara:** per obiettivi da 1 a 3 km prima c'era un numero, **dopo** «Nessuna previsione sotto i 3 km». Da 3 km alla mezza non cambia nulla.
- **Alimenti da USDA:** i nuovi inserimenti hanno i carboidrati senza la fibra (yogurt greco 171312: **3,43 → 3,23 g**; un alimento con 60,3 g totali e 24,9 g di fibra: **60,3 → 35,4 g**). Le kcal non cambiano. **Gli alimenti già salvati non si riscrivono**: per correggerli si ripete la ricerca USDA sulla scheda.

**12/11/2026 — Tabella del Compendium 2024 (SCI-EN-04):** nella scheda «Fabbisogno fattoriale» le sessioni di forza, calisthenics, bici, nuoto, cammino, escursione e canottaggio **senza kcal dell'orologio** prima erano «senza stima» (EAT 0, fattoriale minimo); **dopo** si contano dal codice del Compendium. Esempi sul profilo di riferimento (72 kg, RMR 1881,963): un'ora di forza aggiunge **173,6 kcal** nette a quel giorno (giorno con 8000 passi, forza e 2800 kcal mangiate: **2345,4 → 2519,0 kcal**; stesso giorno senza diario: **2294,9 → 2487,8 kcal**), con intervallo di sforzo fino a +180 kcal; un'uscita in bici di 25 km in un'ora (01040, 10 MET) **+641,6 kcal**; 2000 m di nuoto in 40 min (18290, 8 MET) **+331,7 kcal**. **Non cambiano:** le sessioni che hanno le kcal dell'orologio (vincono sempre), la corsa (SCI-EN-07), RMR, fabbisogno osservato, obiettivo e limite di kcal salvato, nessun dato salvato. Le sessioni live solo in Sinew restano «senza stima».

**11/11/2026 — TDEE fattoriale (SCI-EN-03/04/05/06 fattoriale/07):** in Energia la scheda «Fabbisogno fattoriale» prima diceva «non disponibile»; **dopo** mostra la media dei 7 giorni completi con i passi (es. profilo di riferimento: un giorno con 15 000 passi e 10 km in 50 min senza diario → 2926,6 kcal; un giorno con 8000 passi, forza senza kcal e 2800 kcal mangiate → 2345,4 kcal). **Non cambiano**: RMR, fabbisogno osservato, obiettivo e limite di kcal salvato (il target resta sul fabbisogno osservato), nessun dato salvato. Chi non ha i passi da intervals.icu vede cosa manca.

Nessuna formula è attiva e nessuna release esiste: oggi non cambia nessun numero dell'utente. Alla release che attiva queste formule (R9 per l'energia, R10 per la BIA, R14 per corsa e massimali) si confronteranno, sugli stessi dati importati, i valori del vecchio Engine (formule da rileggere nei suoi `docs/NUTRITION_*.md` e `BIA_PROPOSAL.md`) con quelli nuovi, per RMR, TDEE, NEAT, EAT, FFM/BF% e target proteici.
