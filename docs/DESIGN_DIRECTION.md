# DESIGN_DIRECTION — «Quadrante» (26/12/2026)

Richiesta dell'utente: «va abbellita in generale, deve essere molto premium». Qui: com'era, cosa si è scelto e perché. Le regole operative
restano in `docs/DESIGN_SYSTEM.md`; i valori sono generati da `packages/tokens`. Confronti prima/dopo in `docs/screenshots/premium/`.

## Com'era (guardato su schermo, 390 px e 1440 px, 3 palette)
| Cosa si vedeva | Perché sembra un modello |
|---|---|
| Titoli di sezione in maiuscoletto da 11 px, e dentro il pannello un'altra etichetta uguale («PESO» / «MEDIA DEGLI ULTIMI 7 GIORNI») | Due livelli diversi con la stessa voce: l'occhio non sa dove comincia una sezione. |
| Pannelli grigi piatti, un solo gradino sopra la pagina (toni 4 → 10 → 12) | Nessuna profondità: pannello, riga, campo e bottone secondario quasi uguali. |
| Le tre palette si distinguevano solo per il bottone | «Minimal» aveva come primario un grigio più scuro del testo: l'azione principale sembrava spenta. «Foresta» usava la menta pastello di Material. |
| Cifre chiave grandi ma con il disegno del testo | Il numero, che è il prodotto, non aveva carattere. |
| Righe che passavano sotto la barra di vetro e nei 12 px sotto di essa | Testo tagliato a metà, sempre visibile. |
| Nessuna risposta al tocco oltre al velo; bottone «in corso» solo più pallido | L'app non sembra reagire. |
| Punto «dati al sicuro» del colore primario | In «Accattivante» era arancione: diceva attenzione mentre tutto era a posto. |
| Tre freccine con tre spessori diversi nei componenti condivisi | Disegnate sul posto invece che prese da un solo insieme. |

## La direzione
**Uno strumento di misura per atleti**: preciso, quieto, con le cifre in primo piano. Il coraggio sta in un posto solo, le cifre; il resto tace.

1. **Voce: l'asse larghezza di Roboto Flex.** Testo alla larghezza naturale (100%), titoli a 130%, cifre a 140%, dato chiave a 151% e peso 400:
   largo e leggero come i numeri di un quadrante. Cifre sempre tabulari.
2. **Gerarchia.** I titoli di sezione sono titoli (16 px, colore del testo). Il maiuscoletto spaziato resta solo alle etichette dei dati e alle testate.
3. **Luce dall'alto.** Tre elevazioni: `panel` (luce interna sul bordo alto, nessuna ombra), `raised` (segmento scelto, bottoni pieni e tonali),
   `float` (solo ciò che sta sopra la pagina: navigazione, fogli, messaggi). Sono ombre interne e non sfumature di sfondo: il colore dietro al
   testo resta piatto e il contrasto resta misurabile dagli strumenti automatici.
4. **Livelli che si vedono**: pagina 3, pannello 10, blocco annidato 14, controllo 19, massimo 25 (toni HCT).
5. **Tre palette, tre materiali.** *Foresta*: smeraldo su nero verde. *Accattivante*: arancio brace su espresso. *Minimal*: grafite senza colore, l'accento è la luce (platino).
6. **Raggi concentrici** sulla griglia da 4: 12 controllo + 4 di margine = 16 pannello; 24 per ciò che galleggia.
7. **Colori con un significato, uguali in ogni palette**: `success`, `warning`, `macro-protein` (orchidea), `macro-carbs` (oro), `macro-fat` (oliva).
   Le macro hanno anche chiarezza diversa e sono sempre accompagnate dal nome.
8. **Scala graduata** come segno proprio, dove misura davvero: la parte non raggiunta dell'anello è una serie di tacche.
9. **Movimento solo in risposta a un gesto o a un dato che cambia**: pressione 0,98, spunta, anello che si riempie, cifra che si assesta quando cambia
   (non all'apertura). Con «riduci movimento» durate a 0 e scala a 1, da un solo interruttore.
10. **La pagina affonda nel buio prima della barra in basso** (telefono): nessuna riga si legge attraverso il vetro.

## Scelte tra alternative
- **Seconda famiglia per le cifre** (un grottesco da display): scartata. Un altro file, un altro ritmo, e il carattere c'era già nell'asse larghezza. Costo: nessuno, vedi «Il peso del font».
- **Cifre strette** (80%) contro **larghe** (151%): le strette sono il tabellone sportivo, già visto ovunque; le larghe e leggere sono lo strumento.
- **Scala graduata anche negli stati vuoti**: provata, guardata, tolta. Copriva la prima riga di testo e su Oggi compariva quattro volte: decorazione.
- **Sfumature di sfondo sui pannelli**: scartate (axe non misura più il contrasto sopra una sfumatura).
- **Spunta verde in ogni messaggio in basso**: scartata, perché alcuni messaggi non annunciano un successo.
- **Verde come colore di stato in tutte le palette**: tenuto, perché lo stato non deve cambiare senso quando si cambia palette.

- **Titolo della sezione in maiuscoletto**: tolto ovunque, anche nelle schermate degli altri rami.
- **Animare ogni cifra che cambia**: provato, tolto dagli orologi. Un cronometro che sfuma ogni secondo non si legge (`Metric ticking`).
- **Data con il giorno della settimana nei campi**: tolto. «sab 26 dic 2026» non entra in mezza riga di telefono e si leggeva «sab 26 dic 20»; il giorno lo dice il calendario.
- **«Oltre il limite» nel Cibo resta rosso** (è un limite che l'utente si è dato), l'anello di un obiettivo superato è ambra (non è un errore).

## Il peso del font (misurato il 26/12/2026)
Il file con l'asse larghezza completo pesa 60 KB contro i 34 di prima. `tools/fonts/limit-axes.py` lo taglia a ciò che i token usano (peso 400–600,
larghezza 100–151%): **33,5 KB**, e 23 KB (non 43) per le lettere estese, scaricate solo se servono. Per questo il peso del dato chiave è 400 e non 380:
400 è il valore di partenza del font e partire da lì elimina un disegno intero (con 380 sarebbero 39 KB).

Oggi, prima apertura vuota, telefono 390, CPU 4 volte più lenta, 1,6 Mbit/s e 150 ms, stessa build con tre file diversi, 10 aperture ciascuno a giri alternati (mediana, minimo–massimo in ms):

| Variante | Primo disegno (FCP) | Contenuto principale (LCP) | Font arrivato | Spostamento (CLS) |
|---|---|---|---|---|
| **34 KB (scelta)** | 426 (412–452) | **2272** (2204–2456) | 1186 | 0,004 |
| 60 KB | 444 (412–492) | 2444 (2364–2648) | 1582 | 0,004 |
| 34 KB con preload | 556 (528–620) | 2276 (2200–2592) | 567 | 0,004 |

Il preload fa comparire prima il carattere giusto ma ritarda il primo disegno e non migliora l'LCP: scartato. Il cambio di carattere non sposta nulla. Sono misure emulate, non di un Pixel.

## Come si controlla
`packages/tokens/src/tokens.test.ts`: contrasto per palette (testo 4,5:1, componenti 3:1), testo sul pannello illuminato, nessun blu (190–260° HSL e
200–285° HCT), distanza tra i livelli, macro distinguibili anche in protanopia e deuteranopia, movimento ridotto. `packages/ui/src/styles.test.ts`:
cifre e titoli sull'asse larghezza, pressione da token, cifre tabulari. `apps/web/src/styles/type.test.ts` e `font.test.ts`:
ogni regola con il corpo di un titolo o di una cifra dichiara la larghezza, il tono dei contorni non scrive mai testo, il file del font copre i token e resta leggero. `tools/e2e/tests/design-premium.spec.ts`: le stesse regole nel browser.

## Non provato qui
Resa su Pixel 9a e iPad Air 4 (neri OLED, sfocatura, fluidità): punti in `docs/ACCEPTANCE.md`.
