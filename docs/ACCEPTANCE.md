# ACCEPTANCE — collaudo delle funzioni della beta (decisione dell'utente, 27/10/2026)

Regola: **una funzione è «approvata» solo quando l'utente la prova su dispositivo (checklist del Release Report) e dà il suo «va bene».** L'AI non segna mai «approvata» da sola. Stati: `non pronta` · `su staging, da collaudare` · `collaudata: da correggere` · `approvata`. Dispositivi: Pixel 9a, iPad Air 4 (PWA), PC Fedora. La beta in produzione richiede che tutte le righe delle fette B1–B4 siano `approvata` (o escluse con una decisione scritta dell'utente).

| Fetta | Funzione | Stato | Note / esito del collaudo |
|---|---|---|---|
| B1 | Installazione PWA, offline, aggiornamento | su staging, da collaudare | shell, palette, impostazioni, ricerca |
| B1 | Account, primo accesso sicuro, sync tra dispositivi | su staging, da collaudare | mai provato contro il Supabase dev reale: serve un utente creato nel progetto dev |
| B1 | Backup, ripristino, importazione | su staging, da collaudare | Impostazioni › Dati |
| B2 | Alimenti (creazione, AI sui campi vuoti, barcode) | su staging, da collaudare | lista/modulo/OFF/scansione/foto: foto AI da provare con la chiave Gemini dell'utente (Pixel 9a); automatizzato: catena e2e (import da Open Food Facts con un nutriente mancante e con confezione) |
| B2 | Ricette | su staging, da collaudare | automatizzato: catena e2e (totali per porzione calcolati a mano) |
| B2 | Dispensa e movimenti di magazzino | su staging, da collaudare | automatizzato: catena e2e («ho contato», acquisto, annulla e rifai); il mangiato scala la dispensa (SNW-460, corretto) |
| B2 | Lista della spesa e costi | su staging, da collaudare | automatizzato: catena e2e (piano meno dispensa, confezioni, costo, acquisto, annulla) |
| B2 | Piano pasti (giorno e settimana) | su staging, da collaudare | azioni veloci dal 18/11 (sezione H); automatizzato: catena e2e (tre giorni, quantità, kcal e macro, «mangiato» anche offline) |
| B3 | Check-in e conteggio kcal | su staging, da collaudare | peso e storico; le kcal arrivano col Piano; automatizzato: catena e2e (pesate offline, un peso di intervals.icu non sovrascrive uno digitato) |
| B3 | Energia / TDEE con «come è calcolato» | su staging, da collaudare | scheda fattoriale e tabella MET (sezione H) |
| B3 | Bilancia S400 (BLE) e composizione corporea | su staging, da collaudare | solo Pixel per il BLE; senza battito; collaudo con la bilancia reale ancora da fare (SNW-1243) |
| B3 | Report sull'andamento della dieta, progressi del fisico | non pronta | automatizzato: catena e2e (trend del peso e riepilogo del consumato, offline e ricarica) |
| B4 | Record e massimali, zone di corsa, goal | non pronta | |
| B4 | Planner allenamenti (sposta/cambia) e script intervals | non pronta | |
| B4 | Workout Live (EMOM, AMRAP, circuiti, intervalli) | su staging, da collaudare | rifatto con la schermata a fuoco e il vassoio comandi (sezione H; punto 31 da ripetere) |
| B4 | Abitudini, costi alimenti, report allenamento | non pronta | |
| B5 | Migrazione dal vecchio Engine (foto incluse) | non pronta | |

Funzioni aggiunte dopo la prima tabella (stesso stato `su staging, da collaudare`, da provare con la checklist qui sotto): Piano pasti con «Sgarro» pianificato e modelli di settimana, Nutri-Score e foto del prodotto, «Compila con AI» (Gemini) e «da fonte di riferimento» (USDA), import ricette, Modalità negozio della spesa, «Salta oggi» nel check-in, foto dei progressi, bilancia S400, intervals.icu in lettura, importazione dal vecchio Engine con quarantena. Dal 12/11 si aggiungono integratori, Workout Live rifatto, calendario con azioni, energia fattoriale con tabella MET, composizione corporea con riferimenti multipli e piano pasti con azioni veloci: vedi la sezione H (punti 39–72) e la tabella di stato.

# Checklist di collaudo dei 7 giorni (dal 12/11/2026)

**Come si usa.** Una riga = un'azione con il risultato atteso. Segna ogni numero `ok` / `no` + una frase se `no` (cosa hai visto, su quale dispositivo). **Non serve provare tutto il primo giorno**: i blocchi sono ordinati per importanza (A e B il primo giorno, il resto lungo la settimana). Dispositivi: **P** = Pixel 9a (Chrome, PWA installata), **I** = iPad Air 4 (Safari, PWA installata), **C** = PC Fedora (Chrome; Firefox o Brave a scelta). Dove non scritto, vale per tutti e tre. Usa dati tuoi veri solo nell'app: **non incollare mai chiavi o backup in chat**. Se qualcosa si rompe, **non cancellare i dati del sito**: prima fai un backup (punto 5) e scrivimelo.

## A. Installazione, aggiornamento, offline (giorno 1)
1. **P, I**: apri l'indirizzo dello staging e installa l'app («Aggiungi a schermata Home»). Si apre a schermo intero, tema scuro, nessun blu.
2. Chiudi e riapri l'app dall'icona: le tue schermate sono dove le avevi lasciate (nessuna pagina bianca).
3. Metti il telefono/tablet in **modalità aereo** e riapri l'app: si apre, il Piano pasti e la Dispensa mostrano i dati; segni un pasto come «mangiato» e il pulsante risponde. Riattiva la rete: l'indicatore di sincronizzazione torna a «sincronizzato» (se hai fatto l'accesso).
4. **Aggiornamento**: quando pubblico una nuova versione, in alto compare il pulsante **Aggiorna** (non si aggiorna da solo). Prima di toccarlo annota l'ultimo pasto registrato; tocca **Aggiorna**: l'app si ricarica, **tutti i dati sono ancora lì** (stesso pasto, stesso peso, stessa dispensa) e in Impostazioni la versione è cambiata. Se dopo l'aggiornamento l'app è vuota o segnala «dati non salvati»: **fermati** e scrivimelo (non ricaricare altre volte).
5. **Backup**: Impostazioni › Dati › **Esporta backup**. Si scarica un file `.json`. Fallo **ora e ogni sera** della settimana; conserva i file (sono tuoi, non vanno condivisi).
6. **Ripristino di prova (solo C, con un secondo profilo del browser o una finestra anonima)**: apri lo staging, Impostazioni › Dati › «Importa o ripristina un backup», scegli il backup del punto 5 e la modalità «ripristina». Compare un'anteprima con i conteggi; conferma. Controlla a campione: un alimento, una ricetta, un peso, una foto-progresso (la miniatura può mancare: le immagini non stanno nei backup, solo la loro scheda), il limite kcal. usa **«Annulla il ripristino»** dalla stessa schermata: lo stato di prima torna.
7. Una pagina che non esiste (es. `/zzz`) mostra una schermata «non trovata» con un modo per tornare, non una pagina bianca.
8. **C**: premi **Ctrl+K**: si apre la ricerca; scrivi «dispensa» e invio: vai alla Dispensa. Esc/indietro chiude senza perdere dove eri.

## B. Account e sincronizzazione (giorno 1–2)
9. **Se hai un account**: Account › accedi. Al primo accesso l'app mostra **quanti dati ha ogni lato** e ti fa scegliere (unisci / usa cloud / usa locale). Scegli **unisci** la prima volta. Le due scelte che sostituiscono i dati chiedono una conferma esplicita.
10. Scrivi un peso su **P**; apri **I** o **C**: entro pochi secondi (o dopo «sincronizza ora») il peso è lì.
11. **Conflitto**: metti **I** in modalità aereo, modifica lo stesso alimento su **I** e su **P** (due valori diversi di una caloria), riattiva la rete su **I**: dopo la sincronizzazione i due dispositivi mostrano **lo stesso valore** (vince l'ultima modifica) e nessun dato sparisce.
12. Esci dall'account (Account › esci): i dati restano sul dispositivo; riaccedi: nessun duplicato.

## C. Cibo, ricette, dispensa, spesa (giorni 1–3)
13. **Alimenti**: crea un alimento a mano (nome, kcal/100 g, proteine). Compare in elenco; modificalo e ricarica la pagina: il valore è quello nuovo. Un campo lasciato vuoto resta vuoto (non diventa 0).
14. **Open Food Facts**: cerca un prodotto per nome e uno per codice a barre (**P**: Scansiona con la fotocamera; se il permesso fotocamera è negato l'app dice cosa fare, non si blocca). Importa: Nutri-Score e foto compaiono se esistono, altrimenti nessuna lettera inventata.
15. **Compila con AI** (serve la tua chiave Gemini, Impostazioni › Chiavi): su un alimento con campi vuoti apri il foglio, genera, accetta solo qualche riga. Nulla si applica da solo; i valori AI sono segnati «stimato». La chiave non compare mai nelle schermate dopo averla salvata.
16. **Ricette**: crea una ricetta con 3 ingredienti e 2 porzioni; controlla i totali per porzione con la tua calcolatrice (kcal e proteine). Prova anche «Importa ricetta» da testo.
17. **Piano pasti**: aggiungi per 3 giorni colazione/pranzo/cena (un alimento, una ricetta). Aggiungi uno **Sgarro** (pizza, 800 kcal, macro ignoti): conta le kcal, i macro restano «sconosciuti» (non 0). Salva un giorno come **modello di settimana** e applicalo alla settimana dopo.
18. Segna una voce come **mangiata**: la Dispensa scala la quantità; **annulla**: la quantità torna. Fallo anche offline.
19. **Dispensa**: «Ho contato» con un valore diverso dallo stimato: la differenza è registrata. Un acquisto aumenta la scorta; annullalo.
20. **Lista della spesa**: viene dal piano meno la dispensa, con le confezioni arrotondate e il costo. Spunta una riga: la dispensa si riempie; annulla: la riga torna. Ricarica la pagina: spunte e annullamenti sono ancora lì.
21. **Modalità negozio** (**P** in negozio, una volta): schermo leggibile, spunte con una mano, funziona senza rete.

## D. Check-in, energia, progressi (giorni 2–7, ogni giorno)
22. Ogni mattina scrivi il **peso** (**P**; se hai la bilancia S400 collegala da Impostazioni › Bilancia (Bluetooth, solo Chrome su Pixel): sali e il peso arriva da solo). Un secondo peso lo stesso giorno non cancella il primo senza dirtelo. Un peso arrivato da intervals.icu **non sovrascrive** quello digitato.
23. Un giorno in cui non registri nulla: **«Salta oggi»**. Il giorno non diventa un buco da rincorrere né un peso 0; toglilo e torna normale.
24. **Progressi**: il trend del peso e il riepilogo del consumato sono coerenti con i dati (somma a mano un giorno). Con meno di una settimana di dati l'app dice che i dati sono pochi invece di dare un numero.
25. **Limite kcal**: impostalo in un posto solo (Progressi/Energia); lo stesso valore compare ovunque.
26. **Energia / TDEE** e «come è calcolato»: ogni numero ha la sua provenienza (misurato / derivato / stimato). Se il profilo (altezza, età) manca l'app lo chiede, non inventa.
27. **Foto dei progressi**: aggiungi una foto di fronte (**P**: fotocamera). La miniatura compare; ricarica: c'è ancora. Elimina la foto: sparisce.
28. **Report** (Report › settimana): i numeri della settimana coincidono con Piano e Check-in.

## E. Allenamento (giorni 3–7)
29. **intervals.icu** (solo lettura): Intervals › Collega con ID atleta e chiave API (restano sul dispositivo). «Aggiorna ora»: attività, allenamenti pianificati e benessere compaiono; nessuno viene scritto su intervals.icu.
    Conflitti e cancellazioni: provati solo con un intervals.icu finto, **qui serve la tua chiave** (SNW-8103). Usa una sessione di prova, non una vera.
    - 29b. Apri una sessione di intervals.icu › «Modifica», cambia la distanza, «Aggiorna ora»: la tua distanza resta e la pagina dice «da intervals.icu, modificata da te».
    - 29c. Cambia la distanza della stessa sessione anche su intervals.icu, «Aggiorna ora»: compare «Conflitti 1» (anche in Collegamento, Impostazioni e Ctrl K); scegli, poi «Annulla» riporta il conflitto.
    - 29d. Cancella su intervals.icu una sessione di prova non modificata, «Aggiorna ora»: «Tolta 1 sessione», con Annulla; la ritrovi in «Rimosse da intervals.icu» con «Ripristina». Se invece leggi «non posso dire con certezza», scrivimelo: intervals.icu risponde in modo diverso dal previsto e non è stato tolto nulla.
    - 29e. Cancella su intervals.icu una sessione che avevi modificato: resta in Sinew come «tua, non più su intervals.icu».
    - 29f. Con un periodo lungo (730 giorni) «Aggiorna ora» due volte: nessuna sessione sparisce e la seconda volta dice «Tutto già aggiornato».
30. **Allenamenti**: crea un allenamento da uno script (es. `10m z1, 5x(3m z4, 2m z1), 10m z1`); l'anteprima e la spiegazione sono corrette; sposta il giorno nel planner e annulla.
31. **Workout Live**: avvia un EMOM o un circuito; pausa, salta una serie, termina. La seduta compare nello storico con durata e serie fatte. Con lo schermo che si spegne o l'app in secondo piano, il cronometro riprende al punto giusto.
32. ~~**Gara**~~ — *rimossa il 24/12/2026 (il modulo gara non serve più)*: l'URL `/training/race` porta alla settimana di Allenamenti; nessuna scheda «Gara».
33. **Navigazione Corpo/Allenati**: la barra bassa ha cinque voci (Oggi, Cibo, Spesa, Corpo, Allenati); «Corpo» ha 4 schede (Check-in, Progressi, Energia, Report), «Allenati» 5 (Settimana, Sessione, Calendario, Registro, Massimali), una sola riga di schede. «Altro» (Impostazioni, Account) si apre dall'icona ⋯ in alto accanto alla lente; Ctrl+K trova ogni pagina. I vecchi indirizzi funzionano.
33b. **Piano pasti › Settimana** (desktop/tablet touch): scorri una voce verso sinistra per «Togli» (con Annulla); Maiusc+C / Maiusc+V copiano e incollano un giorno intero (o dal foglio «Copia, sposta, scambia» › Appunti).
34. **Record**: un nuovo massimale compare tra i record; «scarta» un suggerimento e dopo il ricaricamento non ricompare.

## F. Dal vecchio Engine (una volta, giorno 1 o 2)
34. Impostazioni › Dati › «Importa o ripristina un backup» (o «Importa da Engine»): scegli il tuo backup del vecchio Engine (lo leggi tu dal tuo dispositivo, non lo mandi a nessuno). L'anteprima mostra quanti alimenti, ricette, pesi, foto verranno importati e cosa è in **quarantena**. Importa: i conteggi coincidono con l'anteprima. Un secondo import dello stesso file **non duplica** nulla.
35. Impostazioni › Importa › Quarantena (`/settings/import/quarantine`): le righe rifiutate hanno un motivo leggibile; puoi scaricarle (senza dati sensibili) o ignorarle.

## G. Aspetto e lingua (qualsiasi momento)
36. Impostazioni › Lingua: Italiano ↔ English; tutte le schermate cambiano, nessun testo resta mezzo tradotto.
37. Impostazioni › Palette: prova ogni palette; nessuna ha blu; testo sempre leggibile.
38. **I** in verticale e orizzontale, **C** a finestra stretta: nessuno scorrimento orizzontale, nessun pulsante troppo piccolo da toccare.
38a. **P** (OLED), in una stanza buia: su Oggi pagina, pannelli e bottoni secondari si distinguono in ognuna delle tre palette; nessuna macchia o scalino nei neri. *(Qui non è provabile: schermi emulati.)*
38b. **P, I**: scorri in fretta Oggi e Alimenti: la barra in vetro resta fluida e sotto di essa non si leggono righe tagliate.
38c. **P, I**: chiudi e riapri l'app installata: titoli e cifre sono larghi (non il carattere di sistema) e il testo non salta mentre compare. La barra di stato ha lo stesso colore della pagina.
38d. **P, I** con «Riduci movimento» attivo nel sistema: premendo un bottone nulla si rimpicciolisce e gli anelli compaiono già pieni.

## H. Novità dal 12/11 (staging del 18/11/2026)
Stesso stato delle righe sopra: `su staging, da collaudare`. Provale dopo A–G; i punti 31 e 34–35 restano validi e vanno ripetuti sulla versione nuova.

**Integratori** (Check-in › Integratori; compaiono anche in Oggi e nel Check-in)
39. **P, I**: apri Integratori e aggiungi un integratore con dose e orari. Risultato: compare nel giorno di oggi; con la voce «fatto» diventa preso, la riga resta in elenco senza sparire.
40. **P, I, C**: segna un integratore come preso da Oggi e poi dal Check-in. Risultato: la stessa presa compare in entrambi; nessun doppio conteggio.
41. **C**: apri Integratori › storico. Risultato: l'aderenza mostra i giorni presi; il grafico compare solo se ci sono dati, altrimenti c'è solo il testo.
42. **P, I, C**: con un integratore che ha una scorta registrata, segna le dosi prese. Risultato: la scorta scende di conseguenza e mostra i pezzi rimasti; un acquisto la rimette a posto. Se non torna, è un `no` da segnalare (la soglia di avviso non è ancora collaudata).

**Workout Live rifatto** (Allenati › Live)
43. **P, I, C**: avvia un allenamento a serie. Risultato: la schermata mostra una sola cosa per volta, con il vassoio comandi in basso e il gesto principale grande (almeno 64 px sul telefono).
44. **P, I**: in verticale e in orizzontale, pausa, salta una serie, termina. Risultato: ogni comando è raggiungibile senza scorrere; la seduta compare nello storico.
45. **P**: con lo schermo che si spegne, ripeti il punto 31. Risultato: il cronometro riprende al punto giusto (la modifica non cambia questo comportamento).

**Calendario con azioni** (Calendario; foglio del giorno)
46. **P, I, C**: tocca un giorno. Risultato: si apre il foglio con le azioni del giorno (sposta, copia, check-in), senza cambiare schermata.
47. **P, I, C**: nel foglio scegli «Sposta» e un altro giorno. Risultato: la voce compare nel nuovo giorno e sparisce dal vecchio.
48. **P, I, C**: nel foglio scegli «Copia» e un altro giorno. Risultato: la voce compare nel secondo giorno; il primo resta com'era.
49. **P, I**: dal foglio apri il check-in del giorno. Risultato: si apre il check-in di quella data, non quello di oggi.
50. **C**: esporta il calendario come `.ics`. Risultato: il file si apre nel calendario del sistema con gli eventi del periodo scelto.

**Foto, scansione e Nutri-Score**
51. **P**: Alimenti › Scansiona, inquadra un codice a barre di un prodotto con dati su Open Food Facts. Risultato: si apre l'alimento con la foto del prodotto e l'attribuzione «Open Food Facts»; se il permesso fotocamera è negato, l'app lo dice.
52. **P, I, C**: apri l'alimento importato: la lettera Nutri-Score compare solo se Open Food Facts la fornisce. Risultato: nessuna lettera inventata; se nessuna lettera c'è, lo schermo non mostra un «C» di default.
53. **P, I, C**: cambia un valore nutrizionale di quell'alimento e salva. Risultato: la lettera resta ma compare l'avviso «lettera di Open Food Facts, valori modificati dopo»; la foto non sparisce.
54. **P**: Compila con AI › «Genera da USDA» (serve la chiave Gemini; la chiave USDA è facoltativa). Risultato: le proposte hanno la provenienza «da fonte di riferimento»; niente si applica da solo; applicando solo le righe scelte restano segnate come da riferimento. Nota: la risposta reale di USDA non è stata provata.

**Energia: fattoriale (TDEE) e tabella MET** (Energia)
55. **P, I, C**: apri la scheda fattoriale. Risultato: ogni attività mostra il nome del codice MET (Compendium 2024) e l'intervallo di sforzo; nessun blocco di testo senza struttura.
56. **P, I, C**: togli un'attività dalla giornata. Risultato: il TDEE cambia e il valore resta coerente con la somma mostrata; ricaricando il dato è lo stesso.
57. **C**: apri «come è calcolato». Risultato: si legge la formula, il codice MET scelto per la sessione e la provenienza di ogni numero (misurato / derivato / stimato).
58. **P, I**: con il profilo senza altezza o età. Risultato: l'app chiede il dato mancante e non inventa un TDEE.

**Composizione corporea dalla bilancia** (Impostazioni › Bilancia)
59. **P**: fai una pesata con la S400 in protocollo. Risultato: il peso e la misura grezza vengono salvati insieme; «Annulla» toglie entrambi; l'interruttore «In protocollo» è acceso nella fascia 04:00–10:59. Nessun battito cardiaco compare in nessuna schermata.
60. **P, I, C**: apri la card «Composizione corporea». Risultato: la stima mostra un intervallo tra le equazioni, il margine, «come funziona» e il riferimento esterno; la stima è sempre a confidenza bassa dichiarata; non cambia RMR, TDEE o target.
61. **P, I, C**: aggiungi un riferimento esterno (DXA, plicometria o Xiaomi, con fonte e data). Risultato: con DXA o plicometria recenti la tessera diventa «Grasso calibrato»; con Xiaomi diventa «Grasso allineato». La lista mostra la fonte di ogni riferimento.
62. **P, I, C**: elimina un riferimento. Risultato: compare «Annulla» e il ripristino riporta la tessera com'era; senza riferimenti la stima torna grezza.

**Piano pasti: azioni veloci** (Piano; vista giorno e settimana)
63. **P, I**: nella vista giorno scorri una voce verso sinistra oltre il 35% della larghezza (o 72 px). Risultato: compare lo sfondo «Togli» che si rafforza; rilasciando la voce sparisce e il messaggio offre «Annulla».
64. **C**: seleziona una voce e premi Canc (o Backspace). Risultato: la voce si toglie con «Annulla» disponibile; il focus passa alla voce vicina.
65. **C**: premi Maiusc+Canc su un pasto, oppure apri il menu del pasto › «Svuota {pasto}». Risultato: il pasto si svuota con un solo «Annulla».
66. **P, I, C**: nel foglio del giorno scegli «Svuota il giorno». Risultato: il giorno si svuota; le voci già mangiate o bloccate restano e il messaggio dice quante sono.
67. **P, I, C**: prova a togliere con gesto o tasto una voce già mangiata o bloccata. Risultato: la voce resta e il messaggio spiega il perché; dal foglio della voce si toglie come prima.
68. **C**: usa ↑ e ↓ per scorrere voci e pasti vuoti; poi A (aggiungi), C (copia), V (incolla), S (scambia). Risultato: S apre «Scambia pasti» su quel pasto; Ctrl, Cmd o Alt non fanno nulla di Sinew; con un campo di testo in focus o un foglio aperto i tasti non agiscono. L'elenco delle scorciatoie è in Impostazioni › Scorciatoie.
69. **C**: nella settimana trascina un pasto su un altro. Risultato: i due pasti si scambiano; trascinando un giorno su un altro lo sposta, e con Maiusc lo scambia; sopra il bersaglio compare «Scambia con…» o «Sposta su…».
70. **P, I**: senza trascinare, apri il foglio del giorno e scegli «Scambia pasti» o «Scambia giorno». Risultato: stesso scambio del trascinamento, senza gesti sul puntatore.

**Importazione dal vecchio Engine con quarantena** (Impostazioni › Dati; Impostazioni › Importa › Quarantena)
71. **P, I, C**: nell'anteprima dell'import scegli la tolleranza sopra il target (predefinito +5%). Risultato: l'anteprima la applica e i conteggi cambiano di conseguenza; importando, i conteggi coincidono con l'anteprima.
72. **P, I, C**: controlla che integratori e foto dei progressi compaiano dopo l'import (dal backup Engine). Risultato: le voci importate ci sono; un secondo import dello stesso file non duplica nulla.
73. **P, I**: in Integratori fai scorrere verso sinistra una dose da prendere, oltre un terzo della riga. Risultato: compare «Preso» dietro la riga, la dose risulta presa con l'ora di adesso e «Annulla» la rimette; un movimento breve non fa nulla.
74. **P, I**: in Alimenti (e in Ricette) fai scorrere una riga a sinistra. Risultato: si apre «Aggiungi» del Piano pasti con quell'alimento (o ricetta) già scelto; non cambia nulla finché non confermi.
75. **P, I**: in Piano pasti › «Fuori piano» fai scorrere a sinistra una voce. Risultato: la voce va via e «Annulla» la mangia di nuovo nello stesso pasto.
76. **P, I, C**: in Check-in, nei campi del benessere, premi ↑ / ↓ (sonno ±15 min, battito, HRV, DOMS ±1, acqua ±250 ml); l'acqua ha anche i tasti − / +. Risultato: i valori cambiano a passi; un campo vuoto non diventa un numero (tranne l'acqua, che parte da zero).
77. **P, I, C**: apri Impostazioni › «Gesti e scorciatoie» (o cercala con Ctrl K). Risultato: l'elenco di tutti i gesti e i tasti, ciascuno con l'alternativa; sul telefono, la prima volta, sotto la lista di Alimenti compare una riga «Puoi far scorrere le righe…» che non torna dopo averla aperta o chiusa.
78. **P (Pixel 9a, Chrome), I (iPad Air 4, Safari)**: tastiera virtuale (SNW-7400). In Alimenti tocca la barra di ricerca e scrivi «pa». Risultato: la barra resta dove era (al più si alza se era molto in basso), la barra di navigazione in basso sparisce finché scrivi, i primi risultati si vedono sopra la tastiera; chiusa la tastiera la navigazione torna e chip/ordine ricompaiono. Ripeti in Ricette, Dispensa, Ctrl K / «Vai a» (solo con tastiera fisica), Spesa › «Aggiungi alla lista» (il foglio occupa lo spazio sopra la tastiera e «Aggiungi» resta visibile), Piano pasti › «Aggiungi», nuovo alimento e nuova ricetta (il pulsante «Salva» resta sopra la tastiera), Check-in (peso, sonno, note), Misure, Assistente (campo domanda). Su iPad Safari la tastiera non ridimensiona la pagina: controlla che il foglio non finisca dietro la tastiera e che la pagina non resti «scivolata» dopo averla chiusa. Non provato in automatico: una tastiera vera.

## I. Collaudo manuale su Firefox, Brave e Safari iPad (SNW-4501)

La matrice automatica (`docs/CI.md`) copre Firefox 155 e WebKit 26 (motore di Safari) sui tre widths, ma **non può provare** ciò che segue: vanno guardati a mano, una volta per release. Segna `ok` / `no` + una frase. Nessun risultato è già stato osservato qui: la colonna è vuota finché non lo provi tu.

| # | Dove | Azione | Atteso | Esito |
|---|---|---|---|---|
| I1 | iPad (Safari, PWA installata) | Apri l'app, metti l'iPad in modalità aereo, chiudi e riapri la PWA | si apre su Oggi con i dati; nessun errore (WebKit non permette di simularlo in automatico) | |
| I2 | iPad | Rotazione verticale ↔ orizzontale su Oggi, Piano, Spesa | layout senza scroll laterale né barra sovrapposta | |
| I3 | iPad | Barra in basso e fogli con la barra home di iOS (safe-area) | niente testo coperto | |
| I4 | iPad | Esporta un backup (File System / condivisione) e reimportalo | file salvato in «File»; reimport riuscito | |
| I5 | iPad | Condividi la lista della spesa (Web Share) | si apre il foglio di condivisione di iOS | |
| I6 | iPad | Campi data e ora (check-in, piano) | il selettore nativo funziona, il valore resta dopo il salvataggio | |
| I7 | iPad | Dopo 7 giorni senza aprire la PWA | i dati ci sono ancora (Safari può cancellare lo storage dei siti non usati: fai prima un backup) | |
| I8 | PC (Firefox) | Oggi, Cibo, Spesa, Corpo, Allenati, Impostazioni | nessun errore in console, nessun layout rotto | |
| I9 | PC (Firefox) | Ricarica con la rete spenta (Strumenti → Lavora offline) | l'app si apre; nessun errore tranne i fetch di rete rifiutati | |
| I10 | PC (Firefox) | Esporta/importa backup; campo data e ora | stesso risultato di Chrome | |
| I11 | PC (Brave) | Scudi attivi: accesso, sync, Open Food Facts, intervals.icu | funzionano, o l'errore dice quale host è bloccato | |
| I12 | PC (Brave) | Foto da file e da fotocamera | l'anteprima compare e il salvataggio riesce | |

Non provabile nemmeno a mano su iPad: Web Bluetooth (la bilancia S400 funziona solo sul Pixel con Chrome) e le notifiche push, assenti in Safari fuori dalla PWA installata.

## Stato per area (18/11/2026)

| Area | Stato | Dispositivi da provare | Note |
|---|---|---|---|
| Integratori (scorte, aderenza, storico) | su staging, da collaudare | P, I, C | punti 39–42 |
| Workout Live rifatto | su staging, da collaudare | P, I, C | punti 43–45; il punto 31 va ripetuto |
| Calendario: sposta, copia, check-in, `.ics` | su staging, da collaudare | P, I, C | punti 46–50 |
| Foto, scansione, Nutri-Score | su staging, da collaudare | P (fotocamera) | foto AI con la chiave reale non ancora provata |
| Compila con AI da USDA | su staging, da collaudare | P | risposta reale di USDA non provata |
| Energia: fattoriale (TDEE) e tabella MET | su staging, da collaudare | P, I, C | punti 55–58 |
| Bilancia S400 e composizione corporea | su staging, da collaudare | P | BLE solo Chrome su Pixel; collaudo con la bilancia reale da fare (SNW-1243); nessun battito |
| Piano pasti: azioni veloci e swap | su staging, da collaudare | P, I (gesti); C (tasti e trascinamento) | punti 63–70 |
| Importazione Engine: tolleranza, integratori, foto | su staging, da collaudare | P, I, C | punti 71–72 |
| Gesti e scorciatoie (Integratori, Alimenti, Ricette, fuori piano, Check-in, pagina elenco) | da collaudare dopo l'integrazione | P, I (gesti); C (tasti) | punti 73–77 |
| Planner allenamenti (sposta/cambia), script intervals | non pronta | — | |
| Record e massimali, zone di corsa, goal | non pronta | — | |
| Abitudini, costi alimenti, report allenamento | non pronta | — | |
| Migrazione completa (foto incluse) | non pronta | — | |
| Sync con utente reale su dev | non pronta | — | serve un utente creato nel progetto dev |

## Lotto 9 — Importazione Engine, dati e sincronizzazione (27/12/2026, `ai/lot/l9-data`)
Con il **tuo backup vero** (mai in git): cose che non ho potuto provare con dati sintetici.
1. **Passi**: dopo l'import, i passi di un giorno che ricordi coincidono con Engine? Se avevi già scritto i passi nel Check-in lo stesso giorno, controlla che non ci siano due valori.
2. **Zone dei dolori (DOMS)**: in quarantena restano le zone che non conosco per nome. Aprile e dimmi i nomi che vedi: li mappo.
3. **Confronto** («Mostra il confronto» in anteprima): i numeri «uguali» sono la gran parte? Le differenze hanno una causa spiegata?
4. **Strada di ritorno**: importa, esci dalla pagina, riapri `Impostazioni › Importa da Engine`: l'annullamento è ancora lì? Modifica un alimento dopo l'import e annulla: la tua modifica deve restare.
5. **File grande** (due anni): la lettura non blocca la pagina e «Annulla la lettura» funziona. Segna quanti secondi ci mette sul Pixel 9a e sull'iPad.
6. **Foto**: se il file elenca foto ma non le contiene compare l'avviso in anteprima.
7. **Backup completo**: il file è `.json.gz`; ripristinalo su un altro dispositivo. Con foto solo nel cloud, dopo «Backup completo» il messaggio dice quante sono state prese dal cloud e quante mancano (provato solo con client finti).
8. **Esporta in tabelle**: `Impostazioni › Dati › Esporta in tabelle (CSV)` si apre in Excel/LibreOffice con numeri e accenti corretti.
9. **Sincronizzazione**: con due dispositivi aperti, una modifica arriva sull'altro entro ~2 minuti senza toccarlo. Se il cloud è pieno compare l'avviso con «Salva un backup» e non sparisce da solo.

## Cosa mi serve a fine settimana
- Per ogni `no`: numero, dispositivo, cosa hai visto (uno screenshot basta; **senza chiavi o dati personali visibili**).
- Un tuo giudizio da 1 a 5 su: velocità, fiducia nei numeri, quante volte hai dovuto «riaprire» l'app per un dato che non c'era.
- Se hai perso un dato in qualsiasi momento: ora approssimativa, dispositivo, cosa avevi fatto prima. È il problema più importante di tutti.

## Cosa NON è garantito in questa settimana (limiti dichiarati)
- Le **immagini** delle foto-progresso e dei prodotti non stanno nei backup (solo la loro scheda): dopo un ripristino su un dispositivo nuovo la miniatura può mancare finché non si risincronizza dalla cartella privata.
- La risposta reale di Gemini/USDA non è stata provata con la tua chiave: i primi riempimenti vanno controllati a occhio.
- Un'app aperta su due dispositivi con versioni diverse: aggiorna entrambi appena compare **Aggiorna**.
