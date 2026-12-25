# I flussi quotidiani e i loro tocchi

Gli otto gesti che un atleta ripete ogni giorno, con il **numero di azioni** che chiedono. Un'azione è un tocco o un campo compilato; lo scorrimento e ciò che l'app fa da sola (lo scanner che legge il codice) non contano. Si parte da «Oggi», la schermata su cui si apre l'app, a 390 px di larghezza (dove è indicato, dalla schermata in cui il gesto nasce).

Il conteggio non è a mano: `tools/e2e/tests/ux-flows.spec.ts` percorre ogni flusso in un browser vero e **fallisce se supera la colonna «Massimo»**. La tabella e la costante `MAX` del test si cambiano insieme. Un massimo si alza solo con una ragione scritta qui.

| # | Flusso | Prima (25/12/2026) | Obiettivo | Adesso | Massimo | Il percorso di adesso |
|---|---|---|---|---|---|---|
| 1 | Mattina: registrare il peso | 3 | 2 | 2 | 2 | scrivi il peso su Oggi · Salva |
| 2a | Pasto dal piano | 1 | 1 | 1 | 1 | Segna mangiato |
| 2b | Alimento abituale fuori piano | 3 | 3 | 3 | 3 | Ho mangiato altro · l'alimento · Registra |
| 2b-bis | Pasto ricorrente di oggi | 3 (dal codice, non misurato) | 1 | 1 | 1 | Segna mangiato |
| 2c | Pasto da zero (solo kcal) | 4 | 4 | 4 | 4 | Ho mangiato altro · Kcal libere · le kcal · Registra |
| 3a | Spesa: segnare il primo acquisto | 3 | 3, poi 1 a riga | 3 | 3 | Spesa · Al supermercato · la riga |
| 3b | Spesa: aggiungere un extra, dal negozio | 6 | 3 | 3 | 3 | Aggiungi · il nome · Aggiungi prodotto |
| 4a | Dopo l'allenamento: registrare la seduta | 5 | 2 | 2 | 2 | Registra una seduta già fatta · Registra |
| 4b | Dopo l'allenamento: il cibo di recupero | 2 | 2 | 2 | 2 | Oggi · Segna mangiato |
| 5 | Consultare Oggi | 0 | 0 | 0 | 0 | si legge |
| 6 | Ripassare la settimana | 2 | 2 | 2 | 2 | Corpo · Report |
| 7a | Correggere il peso di ieri | 4 | 4 | 4 | 4 | Corpo · la riga · il peso giusto · Correggi |
| 7b | Correggere un pasto segnato per sbaglio | 2 | 2 | 2 | 2 | Cibo · la spunta |
| 8 | Alimento da codice a barre | 5 | 4 | 4 | 4 | Cibo · Alimenti · Scansiona un prodotto · Salva |

## Le scelte

- **Peso su Oggi.** Il campo è vuoto di proposito: con l'ultimo peso già scritto dentro, un tocco distratto salverebbe un dato falso come misurato. Stessi limiti e stesso record del Check-in, con «Annulla». Grasso, nota e benessere restano nel Check-in.
- **Pasto ricorrente.** Un tocco lo mette nel piano e lo segna mangiato; «Annulla» toglie entrambe le cose. Saltarlo o gestirlo resta nel Piano pasti.
- **«Ho mangiato altro»** si apre sul pasto dell'ora (colazione 4–11, pranzo 11–15, spuntino 15–18, cena 18–24, spuntino di notte). Resta modificabile nel foglio.
- **Seduta già fatta.** Il modulo si apre con sport, giorno e durata del programma e lo dichiara («Dal programma: correggila se è andata diversamente»). La seduta fatta si riconosce con la stessa regola del Calendario (`pairWorkouts`): su Oggi «Avvia» lascia il posto a «Fatto» e alla durata reale.
- **In negozio** non si esce per aggiungere: il foglio si apre lì, già su «Prodotto non alimentare».
- **Codice a barre.** «Salva» sull'anteprima scrive lo stesso alimento che il modulo salverebbe senza modifiche; «Modifica» apre il modulo. Se il modulo rifiuterebbe i valori, si apre il modulo sul campo da correggere.
- **2b e 2c non scendono**: togliere la conferma vorrebbe dire registrare una quantità che la persona non ha visto. **7a** nemmeno: una correzione resta esplicita.

## Regole che ne derivano

1. Un gesto quotidiano si fa **dove nasce il bisogno**, non nella schermata che possiede il dato.
2. Si precompila ciò che è **dichiarato** (il programma, il piano), mai una **misura**.
3. Una sola strada per lo stesso posto dentro una sezione.
4. Ogni scorciatoia che scrive ha il suo «Annulla».
5. Una barra fissa compare solo quando ha qualcosa da fare; il messaggio di esito sta sopra la barra, mai sul bottone.
