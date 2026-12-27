# Usabilità: il costo d'uso dei flussi quotidiani

Obiettivo (utente 26/12/2026): «devi migliorare l'usabilità di molto». Qui si **misura** quante azioni costa ogni gesto quotidiano e si riducono quelle che non servono. Un'**azione** è un tocco, un campo scritto o un tasto premuto di proposito; lo scorrimento e ciò che l'app fa da sola (il focus sul campo giusto, lo scanner che legge) non contano. Scenario: **app appena aperta su Oggi, dati di ieri presenti**, 390 px.

Il conteggio non è a mano: `tools/e2e/tests/usability-flows.spec.ts` (con `support/walk.ts`) percorre i flussi in un browser vero e **fallisce se superano il «Massimo»**; i flussi già coperti da `ux-flows.spec.ts` (peso su Oggi, pasto del piano, codice a barre…) restano lì e in `docs/UX_FLOWS.md`. Tabella e costanti `MAX` si cambiano insieme; un massimo si alza solo con una ragione scritta qui.

## Tabella dei flussi (prima → dopo)

«Misurato» = contato dal test su 390 px; «stimato» = dal codice, non misurato (dichiarato).

| # | Flusso | Prima | Dopo | Minimo teorico | Stato |
|---|---|---|---|---|---|
| 1 | Segnare mangiato il prossimo pasto | 1 | 1 | 1 | misurato (`ux-flows` 2a) |
| 2a | Fuori piano: un alimento noto | 3 | 3 | 2 | ✓ misurato (`usability-flows` U2a: **2**, massimo 2): «Ho mangiato altro» offre per primo l'alimento che mangi di solito a quell'ora, quantità abituale già compilata (D3). Senza abitudine (meno di 3 volte) resta il percorso di `ux-flows` 2b: 3 |
| 2a-bis | Fuori piano: «Come ieri» | — | 1 | 1 | ✓ misurato (`usability-flows` U2b: **1**, massimo 1): riga «Pranzo come ieri» su Oggi, con «Annulla»; sparisce quando il pasto ha già qualcosa |
| 2b | Fuori piano: un alimento nuovo (solo kcal) | 4 | 4 | 3 | misurato (`ux-flows` 2c), stessa nota |
| 3a | Spesa: aggiungere un alimento già comprato | **6** | **4** | 3 | misurato (U3a) |
| 3b | Spesa: aggiungere un alimento cercandolo | **6** | **5** | 4 | misurato (U3b) |
| 3c | Spesa: aggiungere un prodotto non alimentare | **5** | **4** | 3 | misurato (U3c); dal negozio resta 3 |
| 3d | Spesa: spuntare un acquisto / annullarlo | 3 / 1 | 3 / 1 | 1 | misurato (`ux-flows` 3a, U3d) |
| 4a | Peso del mattino su Oggi | 2 | 2 | 2 | **fuori perimetro** (altro agente) |
| 4b | Check-in del mattino completo (peso, sonno, FC, salva) | **6** | **5** | 4 | misurato (U4), con l'abitudine del benessere |
| 5a | Avviare l'allenamento di oggi | 2 | 2 | 1 | misurato (U5) |
| 5b | Chiuderlo con lo sforzo | ≥4 | ≥4 | 3 | **stimato** dal codice: Termina · Salva · sforzo · Oggi (serve un orologio vivo per misurarlo) |
| 6 | Registrare una seduta già fatta | 2 | 2 | 2 | misurato (`ux-flows` 4a) |
| 7a | Ricerca da tastiera: un alimento o una ricetta | **non trovabile** (solo schermate) | **3** (Ctrl K · nome · Invio) | 3 | misurato (U7a) |
| 7b | Ricerca da tastiera: un'azione («Aggiungi alla spesa») | non esisteva | **3** | 3 | misurato (U7b) |
| 7c | Ripetere l'ultima scelta | 3 | **2** (Ctrl K · Invio) | 2 | misurato (U7c) |
| 8 | Pianificare un pasto in un giorno | ≈4 | ≈4 | 2 | **stimato**, è del Piano pasti (altro agente): proposta sotto |
| 9a | Alimento da codice a barre | 4 | 4 | 3 | misurato (`ux-flows` 8) |
| 9b | Trovare un prodotto per nome (Open Food Facts) e salvarlo | ≈5 | ≈5 | 4 | **stimato** |
| 10 | Annullare un errore | 1 | 1 | 1 | misurato per spesa (U3d), check-in, peso, seduta e pasto: ognuno ha «Annulla» in un tocco |

## Cosa costava (e dove)

Elenco dei costi trovati leggendo il codice e percorrendo i flussi; **✓** = risolto qui, **→** = proposta/backlog.

- ✓ **Campi vuoti da digitare.** Aggiunta alla spesa: la quantità si scriveva sempre. Ora parte da quella dell'ultimo acquisto, o da «1 confezione» se l'alimento si vende a confezioni; nessuna quantità inventata se non c'è nulla (`startingQuantity`). Lo stesso in Dispensa › «Ho comprato».
- ✓ **Ricerche senza «ultimi usati».** Aggiungi alla lista apriva un campo vuoto: ora offre subito gli alimenti comprati di recente (`usualPurchases`, gli acquisti annullati non contano). Ctrl K apriva sempre le stesse schermate: ora in cima c'è ciò che hai scelto per ultimo.
- ✓ **Nessuna scorciatoia.** Ctrl K trova alimenti e ricette (oltre alle schermate) e ha «Fai subito» (Aggiungi alla spesa, Ho mangiato altro con il pasto dell'ora, Registra il peso, Registra una seduta, Scansiona un prodotto). «/» porta alla ricerca di Alimenti, Ricette e Dispensa. Elencate in Impostazioni › Gesti e scorciatoie.
- ✓ **Schermate intermedie.** «Prodotto non alimentare» richiedeva un cambio di scheda: se il testo cercato non è un alimento compare «Aggiungi «x» come prodotto» (un tocco, senza prezzo né ripetizione; si completano dalla scheda del prodotto).
- ✓ **Focus e tastiera.** I fogli per scrivere (Aggiungi alla lista, Dispensa) e il Check-in mettono il cursore sul primo campo **solo con un puntatore preciso** (mouse/tastiera: nessun tocco per iniziare a scrivere); sul telefono no, perché la tastiera salirebbe sul foglio prima che tu scelga. `enterKeyHint` su tutti i campi dei flussi (avanti / fatto / vai), `inputMode` già corretto.
- ✓ **Invio che salva.** Nei fogli «Aggiungi alla lista» e «Dispensa» Invio salva quando c'è tutto (non sui pulsanti né sull'elenco delle unità).
- ✓ **Valori predefiniti intelligenti.** Oltre alla quantità: la sezione Benessere del Check-in si apre da sola se negli ultimi 3 giorni hai scritto sonno/FC/HRV/acqua (`keepsAHabit`; una lettura del dispositivo non è un'abitudine tua). Chi non lo fa la trova chiusa.
- ✓ **Orario del pasto più vicino**: già c'era per «Ho mangiato altro» (`slotAt`); ora lo usa anche l'azione di Ctrl K.
- → **Ritorno alla schermata sbagliata**: i fogli sono rotte e il «Chiudi» torna dove erano; nessun caso trovato nei flussi del perimetro.
- → **Tastiera che copre il campo**: le azioni dei fogli stanno nel piede fisso (`ActionBar`), sopra la tastiera; nessun difetto visto a 390 px (il test «nothing covers the field of the code» resta).

## Proposte per altri agenti (non toccato qui)

1. ✓ FATTO 26/12/2026 (ai/ux/plan-skip) — **Fuori piano (Piano pasti, `features/mealplan/OtherSheet`)**: «Ripeti ieri / Come ieri» per il pasto dello stesso slot (1 tocco da Oggi, con «Annulla»), e un campo di ricerca già con il cursore (stesso `focusField` del `Sheet`) più «ultimi mangiati» come chip nei fogli di aggiunta. Atteso: 2a da 3 a 2 e fino a 1 con «Come ieri».
2. **Pianificare un pasto (flusso 8)**: nel foglio di aggiunta al giorno, ultimi usati/preferiti e quantità abituale (ultima porzione registrata) già compilata; stessa regola di `startingQuantity`.
3. **Training**: nella pagina Live, un tocco «Termina e salva» quando la seduta è completata (oggi: Termina · Salva), e lo sforzo chiesto nella stessa schermata del salvataggio.
4. **Campi data (DateField, altro agente)**: il foglio «Ho comprato» ha ancora «Scade il» come campo data nativo: quando arriva il DateField, tenerlo vuoto per default (già così) e fuori dal percorso dell'Invio.

## Decisioni di prodotto (non prese, con raccomandazione)

```
D1. Lista «Primi passi» al primo avvio (alimenti, piano, profilo)?  raccomando: sì, ma come riga chiudibile su Oggi, non un percorso obbligato. Predefinito se non rispondi: NO (non faccio nulla).
D2. Benessere del Check-in: aperto SEMPRE (non solo con l'abitudine)?  raccomando: no, resta adattivo (chi non lo usa non lo vede). Predefinito: adattivo, come ora.
D3. «Ho mangiato altro»: proporre in automatico l'alimento più mangiato a quell'ora?  raccomando: sì, come prima chip (mai già registrato). Predefinito: no, finché non decidi.
```

## Come si legge il test

`Walk` (in `tools/e2e/tests/support/walk.ts`) conta `tap`, `type`, `press`; `E2E_FLOWS=1` stampa i percorsi: `E2E_FLOWS=1 E2E_PORT=6020 pnpm --filter @sinew/e2e test usability-flows --project=phone --trace off`. I dati sono sintetici (`todayBackup` + due acquisti di latte) e il giorno viene da `support/clock.ts`.

## Verifiche e note

- **Tastiera virtuale (ramo `ai/ux/keyboard`, altro agente)**: il «salto del layout» scrivendo nella ricerca da telefono lo risolve quel ramo con un meccanismo unico (`keyboard.ts`, viewport, CSS di shell/Sheet/ListBar). Qui non è stato toccato. Compatibilità: il cursore automatico (`Sheet focusField`, Check-in) scatta **solo con puntatore preciso**, quindi su touch non apre mai la tastiera; «/» in `ListBar` e `enterKeyHint` non toccano i CSS di quel ramo (conflitto atteso solo in `docs/LEGACY_MAP.csv`, da tenere entrambe le righe).
- Eseguiti (un solo comando alla volta, workers=1): `usability-flows` + `ux-flows` su 390/820/1440 (63 test verdi), `design-audit-oggi-cibo`, `consistency` (gutter/titoli, 3 larghezze), `pantry-shopping`, `list-swipe`, `gestures-2`, `keys-route`, `checkin-progress`, `body-nav`. Budget prima visita 203,9 KB gzip (limite 208), JS iniziale 92,3 KB. Non rieseguiti per memoria esaurita: i test axe per palette di `consistency` (forest/vivid/minimal) e `a11y-*`: da lanciare quando la macchina è libera.
- Difetti visti negli screenshot (390/1440), non corretti: nel foglio «Aggiungi alla lista» il pulsante primario resta visibile ma disabilitato accanto a «Aggiungi «x» come prodotto» (due azioni in competizione: da ridisegnare nascondendo il primario finché non si sceglie un alimento); la riga di aiuto di Ctrl K si spezza su 2 righe a 1440 (larghezza massima del campo, di prima).

---

# Usabilità: decisioni di prodotto

Decisioni prese dal lavoro «diario del giorno» (26/12/2026). Ognuna ha la raccomandazione e il valore usato; si cambia con una riga.

| Decisione | Raccomandazione (usata) | Alternativa |
|-----------|-------------------------|-------------|
| Cosa misurano le barre di Cibo e Oggi | Il **mangiato** (log). Il piano è una riga di riferimento («Pianificato 2.100 kcal») | Barre del piano |
| Obiettivo di una barra | Il **massimo** del limite se c'è, altrimenti il **minimo**; un minimo raggiunto non è mai «oltre» | Intervallo disegnato a due tacche |
| Limite mancante | «Nessun obiettivo» (mai 0), una sola volta, con il gesto «Imposta gli obiettivi» | Barra vuota |
| Giorno senza registrazioni | «Niente registrato» (mai quattro zeri) | Mostrare 0 |
| Superamento | Barra in tinta d'errore **più** segno ▲ **più** parole («Oltre l'obiettivo di 300 kcal») | Solo colore |
| Giorno non finito | Un minimo non raggiunto è «Mancano X», non un fallimento | «Sotto» |
| Vista di default | «Essenziale» (energia + macro). «Dettagli» (`?detail=1`) aggiunge fibre, zuccheri, grassi saturi, sale | Micronutrienti completi: servono i dati per alimento (V1.1, SNW-7703) |
| Sodio | Si mostra il **sale** (è il dato che l'alimento ha); il sodio non si deriva in silenzio | Convertire sale→sodio con avviso |
| Tinte dei macro | Token --color-macro-carbs/protein/fat del ramo premium (ripiego sui ruoli colore finché non sono uniti); mai blu; il significato sta nelle parole e nei numeri (nella palette «minimal» due tinte coincidono, per questo) | Un'icona per macro |
| Recap in parole | Frasi costruite dalle proiezioni (nessuna IA), solo ciò che ha il dato | Testo generato dall'assistente |
| «Questa settimana» in Oggi | Ultima della colonna, chunk a parte, sparisce se la settimana è vuota | In cima |


---

## Risposte dell'utente alle decisioni di prodotto (26/12/2026)

| Decisione | Risposta | Effetto |
|-----------|----------|---------|
| D1 Lista «Primi passi» al primo avvio come riga chiudibile su Oggi | **No** | Non si costruisce. |
| D2 Benessere del Check-in sempre aperto | **Adattivo** (come ora) | Resta aperto da solo solo se nei 3 giorni precedenti hai scritto sonno, FC, HRV o acqua. |
| D3 «Ho mangiato altro»: proporre l'alimento più mangiato a quell'ora | **Sì** | Da implementare nel Piano pasti (OtherSheet), come prima scelta con Annulla. |


## Piano: «Salta», «Ho mangiato altro» e Dispensa (26/12/2026, ai/ux/plan-skip)

- **Q1 (a) «Salta»**: una voce del piano che non mangi resta visibile, barrata e con la parola «Saltato»; esce dal pianificato (gap/scarto, totali del pasto e del giorno, prenotazione di dispensa) e dal conteggio dell'aderenza (`activePlan` nel dominio: né mangiato né deficit; un giorno di sole voci saltate non ha piano, `null` e non 0, e non rende «dato mancante» la settimana). Campo opzionale `skipped` della voce (nessuna migrazione, nessuna formula nuova). Gesto: swipe **verso la fine** (seconda direzione di `SwipeRow`, un'unica implementazione), alternativa senza gesto: tasto X sulla voce, «Salta» nel foglio ⋯ e in «Altre azioni» della voce; «Rimetti» (swipe, pulsante di ripristino sulla riga, X). Una voce già mangiata non si salta. Tutto con «Annulla»; elencato in Impostazioni › Gesti e nei tasti del piano.
- **D3 sì**: «Ho mangiato altro» apre con «Con un tocco»: l'alimento più mangiato a quell'ora (il log tiene il pasto, non il minuto: l'ora ±90 minuti è letta come i pasti che tocca, `slotsNear`; ultimi 60 giorni; nessuna proposta con meno di 3 volte; quantità abituale = mediana) e «Come ieri» (stesso pasto del giorno prima, una sola scrittura atomica). Cursore sulla ricerca con puntatore preciso (`focusField`). «Come ieri» è anche su Oggi (1 tocco).
- **Q4 (a) Dispensa**: la ricerca è la prima cosa sotto il titolo; «Cosa avrò il…» (data di proiezione, `?on=`) è una sezione chiusa (si apre da sola con `?on=` e si chiude al «Torna a 7 giorni»). La frase lunga del sottotitolo è passata lì dentro: con una riga di titolo il campo sta a 192 px e non si alza più con la tastiera (`keyboard.spec` ≤ 2 px anche su Dispensa; eccezione tolta).

## Editor di un alimento su desktop (Q6 a, utente 27/12/2026)
Da 90rem lista e dettaglio sono affiancati e scorrono per conto proprio: «nessuno scroll» non vale più lì. Il limite di altezza dell'editor è **1,4 schermi** su desktop (misurato 1,23), resta **1 schermo** a tablet e **2** a telefono (`foods.spec.ts`). Form a una colonna nel pannello: le due colonne schiacciavano i campi (lotto 5).
