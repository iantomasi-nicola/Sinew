# SCIENTIFIC_METHODS — metodi, formule e fonti

Stato: **processo definito, registro vuoto**. Nessuna formula è ancora stata scelta per Sinew: la revisione sistematica è la milestone **R-SCI**.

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
Raggiungibili dalla sessione AI: E-utilities di PubMed (abstract e metadati), registro npm. I testi integrali degli editori spesso non lo sono (paywall/403): la lettura sul testo primario è l'eccezione e va dichiarata.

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
| 8 | Zone di corsa | Modello (soglia/FC/passo) e previsione gara (VDOT/Riegel) con incertezza |
| 9 | 1RM e massimali | Equazioni per ripetizioni, calisthenics con zavorra |
| 10 | Score di sforzo/recupero (V1.4) | Solo se validati |

## Candidati già noti dal vecchio progetto (da **rileggere**, non ancora accettati)
Fonte: `BIA_PROPOSAL.md` e `NUTRITION_AUDIT.md` del vecchio Engine. Stato in questo progetto: **non verificati**.
| Argomento | Candidato | PMID (dal vecchio audit) | Note |
|---|---|---|---|
| Massa magra da BIA, atleti | Matias et al. 2021 (FFM, 4 compartimenti, 50 kHz) | 32770535 | Ingressi: H²/R, peso, sesso; R mano–piede, non piede–piede (estrapolazione); validazione esterna Campa 2022 (PMID 35810579) |
| BIA piede–piede, accuratezza | Nickerson 2019; Nana 2022; Jebb 2000; Oliver 2026 (SR) | 30789577; 35094958; 10743490; 41718193 | Limiti individuali ampi; meglio per le tendenze |
| Differenze tra dispositivi BIA | Bennett 2024 | 39047869 | R varia fino al 24,6% tra dispositivi |
| Idratazione e protocollo di misura | Slinde 2001; Saunders 1998; Androutsos 2015 | 11566645; 9624647; 25158295 | Pesata mattutina a digiuno e stesso orario |
| Costo energetico del passo | Ludlow & Weyand 2017 (come citato nel vecchio audit) | — | Da ritrovare e leggere |
| Dispositivi da polso e kcal | Shcherbina 2017 (come citato) | — | Errore ≥ 20% sulle kcal |

## Registro delle formule adottate
*(vuoto: si compila in R-SCI. Per ogni voce: ID, grandezza, equazione, coefficienti, unità, DOI/PMID, popolazione, errore, limiti, alternative scartate, stato P/A/S, versione, data di attivazione, test.)*
