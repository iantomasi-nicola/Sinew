# UX «grezza»: schermate da rifare (26/12/2026)

Audit con occhio da designer di prodotto su screenshot reali a 390/820/1440, dati sintetici ricchi e vuoti (spec temporaneo, non committato). Scheda **Peso** di Oggi, campo data, Piano pasti e Allenamento: di altri agenti, esclusi.
Ordine per impatto (visibilità × frequenza). **FATTO** = corretto in questo ramo; **BACKLOG** = registrato in `docs/LEGACY_MAP.csv` (SNW-72xx).

| # | Schermata | Difetto (evidenza) | Proposta | Stato |
|---|-----------|--------------------|----------|-------|
| 1 | Oggi | La prima cosa è un riquadro «0 kcal» enorme con tre macro a zero: dice cosa è stato mangiato (niente), non cosa fare adesso. Il pulsante «Segna mangiato» è il terzo blocco. | «Adesso» in cima: il prossimo pasto come gesto principale; il progresso del giorno in una riga sobria (kcal su kcal + barra), le macro piccole sotto. | FATTO |
| 2 | Dispensa › Scade presto | Su telefono i due pulsanti stanno a destra e comprimono il nome, che va a capo con quantità ed etichetta; «Scaduto» ha lo stesso tono di «Scade tra 2 giorni». | Riga a due livelli: nome + quantità, etichetta di stato; azioni su una riga propria a larghezza piena. «Scaduto» con tono d'errore (sempre anche a parole). | FATTO |
| 3 | Energia | «Obiettivo energetico: Non disponibile finché…» e righe «Serve il profilo»: spiegano cosa manca senza offrire il gesto. | Ogni voce mancante diventa un'azione («Inserisci altezza e nascita») e la progressione («2 di 10 pesate») ha una barra. | FATTO |
| 4 | Andamenti (area con un solo grafico/scheda) | A 1440 la scheda «Medie al giorno» ha un divisore interno e una metà vuota (SNW-7004). | La riga con un solo elemento occupa tutta la larghezza, senza fessura. | FATTO |
| 5 | Cibo › Alimenti | Le kcal si perdono nella riga di descrizione; nessun «usati di recente» quando la ricerca è vuota. | kcal in evidenza a destra, macro sotto; (flows: ultimi usati e preferiti). | FATTO (kcal) · BACKLOG (recenti: agente flows) |
| 6 | Check-in | Due righe «collegamento» (integratori, benessere) con peso uguale al modulo; testo guida lungo. | Gerarchia: modulo, poi una sola riga di collegamenti. | BACKLOG |
| 7 | Dispensa (testa) | Il campo «Proiezione al giorno» (data nativa vuota «mm/dd/yyyy») occupa il primo schermo prima della lista. | Spostarlo in un foglio «Vedi un altro giorno»; l'oggi è il caso comune (agente datefield per il campo). | BACKLOG |
| 8 | Andamenti (due grafici) | Selettori solo a sinistra: quote diverse (SNW-7005). | Selettori in una riga sopra entrambi. | BACKLOG |
| 9 | Ricerca alimenti da telefono | Con la tastiera la pagina si sposta e i risultati restano coperti. | Viewport/guscio: agente keyboard. | BACKLOG (altro agente) |

## Proposte per schermata

### Oggi (telefono 390)
Prima: `Alimentazione ▸ [0 kcal + 3 macro a zero + «Ho mangiato altro»] ▸ Prossimo pasto ▸ Più tardi ▸ Allenamento ▸ Peso ▸ Spesa`
Dopo: l'azione viene prima del consuntivo.
```
Oggi · sabato 26 dicembre
ADESSO                         Piano
┌───────────────────────────────┐
│ Colazione              120 kcal│
│ Uova di prova                  │
│ [      Segna mangiato        ] │   ← un solo gesto primario
└───────────────────────────────┘
Oggi: 0 di 480 kcal    ▒░░░░░░░░░   ← una riga + barra
 P 0/24 · C 0/48 · G 0/14 g        ← macro piccole, una riga
 Ho mangiato altro  ›
PIÙ TARDI OGGI
 Pranzo · Pasta al sugo   360 kcal
```

### Cibo › Alimenti
```
Prima:  [thumb] Nome                        [NS]  ›
                100 kcal · P 5 · C 10 · G 3
Dopo:   [thumb] Nome                      100 kcal ›
                P 5 · C 10 · G 3 · per 100 g   [NS]
```
