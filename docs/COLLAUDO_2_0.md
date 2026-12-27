# Collaudo Sinew 2.0 (staging)

URL: https://staging.sinew-bsh.pages.dev (si aggiorna da solo quando la CI è verde; controlla in Impostazioni › Informazioni che la versione sia quella annunciata).
Dispositivi: Pixel 9a (Chrome), iPad Air 4 (Safari, PWA installata), PC Fedora (Chrome, Firefox, Brave).
Come segnalare: per ogni punto scrivi OK / NO / «strano» e, se NO, cosa hai visto e su che dispositivo. Una riga basta.
Le voci marcate **(se presente)** dipendono da lavori ancora da unire: se non le vedi, non è un difetto, è «rimandato».

## 0. Prima di iniziare (tutti i dispositivi)
1. Apri l'URL, installa la PWA (Pixel: menu › Installa; iPad: Condividi › Aggiungi a Home). Atteso: si apre a schermo intero, nessuna pagina bianca.
2. Impostazioni › Palette: prova le 3 (forest, minimal, vivid). Atteso: nessun blu da nessuna parte, testo sempre leggibile.
3. Metti l'aereo e ricarica. Atteso: l'app si apre e i dati ci sono.

## 1. Telefono (Pixel 9a) — usabilità e tastiera
4. Alimenti: tocca la ricerca e scrivi «pasta». Atteso: la barra resta ferma, i risultati restano visibili sopra la tastiera, nessun salto.
5. Ripeti la prova su Dispensa, Ricette, Spesa, Check-in: stesso comportamento. Atteso: il campo non si sposta di più di pochi pixel.
6. Chiudi la tastiera: la pagina torna com'era, nessun vuoto in basso.

## 2. Oggi
7. Apri Oggi. Atteso: in cima «Prossimo pasto»; barre di carboidrati, proteine e grassi con consumato/obiettivo; barra kcal; nessun salto di layout mentre carica.
8. Tocca «Segna mangiato» su un pasto. Atteso: la barra si aggiorna, c'è Annulla.
9. «Pranzo come ieri» (o altro pasto). Atteso: 1 tocco, con Annulla.
10. Scheda «Questa settimana» e scheda Peso: aprile e controlla che i numeri non si ripetano nella stessa schermata.
11. Scheda Peso: i tasti − e + sul valore (tieni premuto per andare veloce). Atteso: cambia a passi di 0,1 kg; «Conferma» salva; il trend si vede come grafico.
12. Quanti tocchi servono per registrare il peso? Atteso: massimo 2.

## 3. Piano pasti
13. Piano, vista giorno: testata fissa con la data mentre scorri.
14. «Salta» un pasto: scorri la riga verso la fine, oppure tasto X, oppure menu ⋯. Atteso: la voce resta barrata con la parola «Saltato», esce dai totali; «Rimetti» la riporta; c'è Annulla. Una voce già mangiata non si può saltare.
15. «Ho mangiato altro»: la prima proposta è l'alimento che di solito mangi a quell'ora. Atteso: 2 tocchi per registrarlo.
16. «Riempi i buchi»: guarda la proposta, cambia un pasto con «Sostituisci con…», prova «I soliti».
17. Sgarro: segna un pasto fuori piano. Atteso: conta nel giorno e nei limiti.

## 4. Dispensa e Spesa
18. Dispensa: la ricerca è in cima; «Cosa avrò il…» è chiusa e si apre al tocco. Scrivi una data e poi tocca «Torna a 7 giorni»: deve rispondere al primo tocco.
19. Spesa: aggiungi un prodotto, spuntalo. Atteso: massimo 4 tocchi dal piano alla spunta.
20. Tutto offline: spunta alcune righe in aereo, riconnetti. Atteso: nessun dato perso.

## 5. Alimenti e Ricette
21. Alimenti: filtri per corsia e ruolo (nell'indirizzo). Atteso: restano dopo il ricarico.
22. Doppioni: apri un alimento › «Unisci» (rotta /foods/…/merge). Atteso: anteprima di cosa cambia, Annulla.
23. Porzione e prezzo si salvano insieme; «Annulla» ripristina anche porzione, confezione e prezzo.
24. Nutri-Score: dall'etichetta, con fonte «utente».
25. Tasto A sulla riga di un alimento (PC): lo aggiunge al piano.
26. Import di una ricetta da link: nella revisione puoi modificare procedimento e tempo **(se presente)**.
27. Foto prodotto: ruota e ritaglio quadrato **(se presente)**.

## 6. Check-in, Energia, Progressi, Obiettivi
28. Check-in: la barra di avanzamento («Pesate», «Giorni con i pasti») al posto della frase.
29. Obiettivi: apri un obiettivo di grasso. Atteso: se la data è passata dice «scaduto» e quanti punti mancano; **non** «raggiunto al 100%» per una sola misura.
30. Barra in basso: il testo che scorre non si vede dietro la barra; si può eliminare un obiettivo (target grande almeno 44 px).
31. Energia: gli indicatori e le spiegazioni si leggono, nessun numero ripetuto.

## 7. Allenamenti
32. Nuova sessione: scegli lo sport. Atteso: lo sport resta salvato; una sessione scritta a mano non ha sport.
33. Forza di 30 minuti: guarda l'energia di quel giorno. Atteso: **+86,8 kcal nette al giorno** rispetto a prima.
34. Blocca/sblocca una sessione, «Duplica» con lo swipe.
35. Editor allenamento con testo ingrandito al 200%: nessun campo tagliato.

## 8. Report e Calendario
36. Report settimana: «In breve», grafico, confronto con la settimana scorsa. Atteso: il confronto kcal compare solo se in entrambi i periodi hai registrato almeno metà dei giorni; altrimenti dice «Confronto non disponibile».
37. «Pianificati e non fatti» elenca gli allenamenti passati non fatti (oggi e futuro non contano).
38. HRV (se presente): una riga per metodo (rMSSD, SDNN, «non indicato»).
39. Condividi › CSV della settimana (punto e virgola, virgola decimale).
40. Calendario: frecce e PagSu/PagGiù tra giorni e mesi con il focus su un giorno; swipe sul telefono; «Riprova» dopo un errore.

## 9. Date e campi data (tutti)
41. Ogni campo data/ora: scegli dal selettore e scrivi a mano. Atteso: una data valida non diventa errore appena lasci il campo; i bottoni non si spostano.
42. Prova il 29 febbraio 2028 e il 31 dicembre: nessun giorno sbagliato.

## 10. Dati, backup, importazione
43. Impostazioni › Backup: esporta; poi importa lo stesso file. Atteso: anteprima di cosa entra, nulla duplicato, Annulla.
44. Importazione dal backup del vecchio Engine **(se presente)**: scegli il file; leggi l'anteprima (cosa entra, cosa va in quarantena e perché); conferma; controlla 5 numeri a campione (peso, un pasto, una ricetta, un allenamento, un obiettivo). Atteso: i numeri tornano; ciò che non è valido è in quarantena, non perso.
45. «Annulla importazione» **(se presente)**: ripristina lo stato precedente senza toccare ciò che hai modificato dopo.
46. Esporta CSV in Impostazioni › Esporta, con anteprima **(se presente)**.
47. Sync su due dispositivi (se hai riattivato Supabase dev): modifica su uno, guarda sull'altro.

## 11. intervals.icu (con la tua chiave, solo sul tuo dispositivo) **(se presente)**
48. Collega intervals.icu. Atteso: le attività arrivano in sola lettura, con la scritta «da intervals.icu».
49. Correggi la distanza di una corsa (es. 10,2 → 10,0). Aggiorna. Atteso: resta 10,0; gli altri campi si aggiornano; la sessione dice «modificata da te».
50. Se cambia anche su intervals.icu dopo la tua modifica: compare **Conflitti** con le due versioni (tieni la mia / usa intervals.icu / per campo, con Annulla); un indicatore col numero in Collegamento.
51. Cancella una sessione su intervals.icu e aggiorna. Atteso: sparisce anche in Sinew, con Annulla per 30 giorni (voce «Rimosse da intervals.icu»). Una sessione che hai modificato tu non sparisce mai. Se sparissero più di 10 sessioni, ti chiede conferma prima.
52. Scollega la rete a metà aggiornamento. Atteso: non toglie nulla.

## 12. Cose che solo tu puoi provare
53. Bilancia S400 (solo Pixel, Web Bluetooth): una pesata dal vivo.
54. Fotocamera: foto di un'etichetta e di un pasto (con la tua chiave Gemini). Atteso: la proposta è «stimata», la confermi tu.
55. Chiave USDA: cerca un alimento; il valore per ml usa la densità della scheda **(se presente)**.
56. iPad: tastiera reale in tutte le schermate (punto 78 di ACCEPTANCE): campo ricerca fermo, nessun bottone coperto.
57. 7 giorni di uso vero con il tuo backup: annota ciò che ti dà fastidio.

## 13. PC (Fedora: Chrome, Firefox, Brave)
58. Ctrl K: cerca un alimento, una ricetta, un'azione; riapre l'ultima scelta. «/» porta alla ricerca.
59. Invio salva nei fogli; nel Piano i tasti A, C, V, S, Delete agiscono sulla voce selezionata, con Annulla.
60. Da 1440 px: Alimenti e Ricette con lista e dettaglio affiancati; il form è a una colonna; l'URL cambia con la voce.
61. Ingrandisci la finestra: nessun vuoto strano a destra, colonne allineate.
62. Firefox e Brave: gli stessi 5 flussi principali (Oggi, Piano, Spesa, Alimenti, Report).

## 14. Numeri che possono cambiare rispetto alla versione precedente
- Forza 30 minuti: +86,8 kcal nette al giorno.
- Obiettivo di grasso al 100% «raggiunto per sempre» → ora conta l'ultima misura (es. 17% «scaduto»).
- Riempimento del Piano: può proporre cose diverse (usa preferiti/esclusi e dispensa).
- Confronto kcal con la settimana scorsa: scompare se i giorni registrati sono pochi.
- «Record battuti» ora conta anche le attività.

## Difetti già noti (non serve segnalarli)
- Oggi ha due bottoni pieni nella stessa vista (SNW-7804).
- L'anello del Peso ha un corpo del testo fuori scala (SNW-7904).
- Il Piano non mostra più i totali macro pianificati (SNW-7902).
- Desktop: con 4 pasti e nessun altro dato, la colonna dei pasti finisce sotto l'altra (SNW-7901).
- «sui 1 giorni» al plurale in «In breve»; il messaggio «Confronto non disponibile» è lungo sul telefono.
