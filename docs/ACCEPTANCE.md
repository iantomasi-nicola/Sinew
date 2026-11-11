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
| B2 | Piano pasti (giorno e settimana) | non pronta | automatizzato: catena e2e (tre giorni, quantità, kcal e macro, «mangiato» anche offline) |
| B3 | Check-in e conteggio kcal | su staging, da collaudare | peso e storico; le kcal arrivano col Piano; automatizzato: catena e2e (pesate offline, un peso di intervals.icu non sovrascrive uno digitato) |
| B3 | Energia / TDEE con «come è calcolato» | non pronta | |
| B3 | Bilancia S400 (BLE) e composizione corporea | non pronta | solo Pixel |
| B3 | Report sull'andamento della dieta, progressi del fisico | non pronta | automatizzato: catena e2e (trend del peso e riepilogo del consumato, offline e ricarica) |
| B4 | Record e massimali, zone di corsa, goal | non pronta | |
| B4 | Planner allenamenti (sposta/cambia) e script intervals | non pronta | |
| B4 | Workout Live (EMOM, AMRAP, circuiti, intervalli) | non pronta | |
| B4 | Abitudini, costi alimenti, report allenamento | non pronta | |
| B5 | Migrazione dal vecchio Engine (foto incluse) | non pronta | |

Funzioni aggiunte dopo la prima tabella (stesso stato `su staging, da collaudare`, da provare con la checklist qui sotto): Piano pasti con «Sgarro» pianificato e modelli di settimana, Nutri-Score e foto del prodotto, «Compila con AI» (Gemini) e «da fonte di riferimento» (USDA), import ricette, Modalità negozio della spesa, «Salta oggi» nel check-in, foto dei progressi, obiettivo gara, bilancia S400, intervals.icu in lettura, importazione dal vecchio Engine con quarantena.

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
30. **Allenamenti**: crea un allenamento da uno script (es. `10m z1, 5x(3m z4, 2m z1), 10m z1`); l'anteprima e la spiegazione sono corrette; sposta il giorno nel planner e annulla.
31. **Workout Live**: avvia un EMOM o un circuito; pausa, salta una serie, termina. La seduta compare nello storico con durata e serie fatte. Con lo schermo che si spegne o l'app in secondo piano, il cronometro riprende al punto giusto.
32. **Gara** (Allenamenti › Gara): inserisci una gara (nome, data, distanza, tempo obiettivo); il conto alla rovescia e il passo obiettivo sono giusti.
33. **Record**: un nuovo massimale compare tra i record; «scarta» un suggerimento e dopo il ricaricamento non ricompare.

## F. Dal vecchio Engine (una volta, giorno 1 o 2)
34. Impostazioni › Dati › «Importa o ripristina un backup» (o «Importa da Engine»): scegli il tuo backup del vecchio Engine (lo leggi tu dal tuo dispositivo, non lo mandi a nessuno). L'anteprima mostra quanti alimenti, ricette, pesi, foto verranno importati e cosa è in **quarantena**. Importa: i conteggi coincidono con l'anteprima. Un secondo import dello stesso file **non duplica** nulla.
35. Impostazioni › Importa › Quarantena (`/settings/import/quarantine`): le righe rifiutate hanno un motivo leggibile; puoi scaricarle (senza dati sensibili) o ignorarle.

## G. Aspetto e lingua (qualsiasi momento)
36. Impostazioni › Lingua: Italiano ↔ English; tutte le schermate cambiano, nessun testo resta mezzo tradotto.
37. Impostazioni › Palette: prova ogni palette; nessuna ha blu; testo sempre leggibile.
38. **I** in verticale e orizzontale, **C** a finestra stretta: nessuno scorrimento orizzontale, nessun pulsante troppo piccolo da toccare.

## Cosa mi serve a fine settimana
- Per ogni `no`: numero, dispositivo, cosa hai visto (uno screenshot basta; **senza chiavi o dati personali visibili**).
- Un tuo giudizio da 1 a 5 su: velocità, fiducia nei numeri, quante volte hai dovuto «riaprire» l'app per un dato che non c'era.
- Se hai perso un dato in qualsiasi momento: ora approssimativa, dispositivo, cosa avevi fatto prima. È il problema più importante di tutti.

## Cosa NON è garantito in questa settimana (limiti dichiarati)
- Le **immagini** delle foto-progresso e dei prodotti non stanno nei backup (solo la loro scheda): dopo un ripristino su un dispositivo nuovo la miniatura può mancare finché non si risincronizza dalla cartella privata.
- La risposta reale di Gemini/USDA non è stata provata con la tua chiave: i primi riempimenti vanno controllati a occhio.
- Un'app aperta su due dispositivi con versioni diverse: aggiorna entrambi appena compare **Aggiorna**.
