# DESIGN_SYSTEM — Sinew

Stato: direzione definita, **implementazione in R5**. Identità e naming in `docs/BRAND.md`; anteprima in `docs/brand/brand-preview.html`.

## Direzione
Tecnico/sobrio, premium, minimale. Riferimenti dichiarati dall'utente: app Google e Samsung (organizzazione, usabilità, velocità, cura), intervals.icu come esempio di serietà tecnica con grafica da evitare. **Solo tema scuro. Nessun blu** nelle interfacce (né blu scuro né sfumature). Accento come richiede Material Design: ruoli colore generati con *Material Color Utilities* (HCT) da un seed non blu.

## Colore: tre palette, tre materiali (26/12/2026, perché in `docs/DESIGN_DIRECTION.md`)
Ruoli generati da `packages/tokens` (`node src/build.ts`), mai scritti a mano: *Foresta* (smeraldo su nero verde, predefinita), *Accattivante* (arancio brace su espresso), *Minimal* (grafite, l'accento è la luce). Struttura, misure e forme sono identiche.
- **Livelli**: pagina `surface-container-lowest`, pannello `-low`, blocco annidato `container`, controllo `-high`, massimo `-highest`: tra uno e l'altro almeno 3,5 toni (test).
- **Significati, uguali in ogni palette**: `--color-success`, `--color-warning`, `--color-macro-protein`, `--color-macro-carbs`, `--color-macro-fat`. Lo stato non si dice mai con il colore primario, le macro non si colorano mai con primary/secondary/tertiary; accanto al colore c'è sempre il nome.
- **Nessun blu**: test su tinta HSL 190–260° e HCT 200–285° per ogni ruolo.

## Tipografia
Roboto Flex auto-ospitato (assi **peso** e **larghezza**; niente CDN: privacy, offline, CSP `font-src 'self'`), cifre tabulari; mono di sistema per equazioni e micro-dati. La larghezza è la voce del sistema: `--font-stretch-text` 100%, `-title` 130%, `-figure` 140%, `-display` 151% con peso 400. I file coprono solo peso 400–600 e larghezza 100–151% (`tools/fonts/limit-axes.py`): un token fuori da lì fa fallire `font.test.ts`. Chi scrive una classe con il corpo di un titolo o di una cifra imposta anche la sua larghezza. Scala completa nella sezione «Pattern».

## Token, componenti, layout e movimento

- **Token come fonte unica** (formato DTCG JSON → CSS custom properties + tipi TS): colore (ruoli Material 3 generati da un seed non blu; solo scuro), tipografia, spaziatura (griglia 4 px), raggi, elevazione, **motion** (durate/curve a molla ispirate a Material 3 Expressive ma con un carattere proprio), z-index, breakpoints.
- Test automatici sui token: **contrasto WCAG AA** per ogni coppia semantica del tema scuro; nessun colore fuori token (stylelint); niente `!important`.
- Componenti (tutti con stati loading/empty/error e tastiera): Button, IconButton, Chip/Segmented, Switch, Field, **QuantityField**, Sheet/Dialog, Menu, Tabs, List/Row, Surface, Pill, Ring/Meter, Toast con Undo, EmptyState, Skeleton, **ProvenanceBadge**, **ProposalReview** (conferma delle proposte AI), set di grafici (linea, barre, anello, zone, sparkline).
- **Layout per dispositivo, non UI mobile ingrandita**: telefono (bottom bar, fogli a tutta altezza), tablet (rail + due colonne), desktop (rail/sidebar, pannelli laterali, tastiera, command palette).
- **Movimento**: spring e shape morphing con parsimonia, solo dove spiega un cambiamento; `prefers-reduced-motion` rispettato da un solo hook/token; mai animazioni che ritardano un'azione.
- Regole del vecchio progetto che **restano** (le hai ripetute più volte): nessun bordino decorativo colorato, nessun numero ripetuto nella stessa schermata, sezioni ripiegabili chiuse di default, niente "messo a caso".

## Regole UX permanenti
- **Aprirla meno**: cattura passiva dei dati, precompilazione da abitudini, conferme a un tocco, niente schermate intermedie.
- Organizzazione prevedibile (barra inferiore su telefono, rail su tablet/PC), azioni principali sempre nello stesso punto; le qualità dei riferimenti diventano **metriche** (tocchi per azione, tempo di risposta).
- Nessun bordino/filetto decorativo colorato; superfici tonali a 5 livelli; ombre minime.
- Un numero compare una sola volta per schermata; sezioni ripiegabili chiuse di default.
- Icone proprietarie su griglia 24 px, un solo set.
- Ogni componente ha stati loading/empty/error, tastiera e focus visibile; bersagli ≥ 44 px su touch.
- Approvazione dello style guide: lo presento alla release di R5 (staging) e raccolgo la reazione dell'utente prima di proseguire con le schermate di dominio; non è un blocco preventivo.

## Direzione visiva aggiornata (utente, 28/10/2026) — «super moderna», glass
Il design non deve sembrare «Material Design Google classico». Riferimento dell'utente: il **vecchio Engine**, in particolare il **menu dello smartphone «mezzo glass di Apple e mezzo Material»** e gli altri elementi con **blur e vetro** (glassmorphism sobrio: superfici traslucide con sfocatura dello sfondo, bordo di luce sottile, profondità per strati). Deve essere **moderna anche a livello visivo**, restando premium, tecnica e sobria. Regole: barra di navigazione inferiore (telefono) e rail (tablet/desktop) in vetro (`backdrop-filter: blur()` + superficie traslucida da token, con ripiego opaco dove il blur non c'è e per `prefers-reduced-transparency`); intestazioni e pannelli sovrapposti (fogli, barre azioni, popover) in vetro; le card di contenuto restano tonali e leggibili (contrasto AA misurato SULLO sfondo reale, mai testo su blur incerto); niente bordini decorativi colorati; accento rame con parsimonia; solo scuro, nessun blu, nessun rosa. Recuperare dal vecchio Engine l'aspetto della barra e degli elementi in vetro come **riferimento visivo** (non il codice: niente `!important`, niente override). Token nuovi per vetro (blur, opacità, bordo di luce) in `packages/tokens`.

## Pattern (passata di design, 28/10/2026)

### Audit: cosa non andava
Le schermate funzionavano ed erano accessibili, ma la **composizione** era lasciata a ogni schermata:
1. **Azioni senza posto fisso**: nella Spesa «Comprato» finiva sotto il testo, nel Check-in «Correggi/Elimina» erano incolonnati a destra, link testuali verdi usati come azioni; nessuna gerarchia (più bottoni pieni nella stessa vista).
2. **Titoli di pagina verdi e grandi** (2 rem, colore primario) senza gerarchia sotto: sezioni, etichette e dati avevano la stessa voce.
3. **Righe di lista senza struttura**: ogni schermata disponeva testo, dato e azione a modo suo.
4. **Nessun ritmo**: spaziature e raggi scelti caso per caso (pillole ovunque, raggi grandi, card tutte uguali).
5. **Stessa barra in basso** su telefono, tablet e desktop; molte aree (Dispensa, Spesa, Check-in, Progressi, Energia, Alimenti, Ricette) raggiungibili solo scrivendo l'URL.
6. Font dichiarato ma **non caricato** (Roboto Flex cadeva sul font di sistema).

### Il sistema scelto
Direzione «strumento di precisione» con vetro sobrio (vedi sopra): superfici grafite a livelli, **vetro solo sugli strati sovrapposti** (barra di navigazione, intestazione, barra azioni su telefono, snackbar), contenuto tonale e leggibile, accento della palette con parsimonia (azione primaria, stato attivo, un dato chiave). Le 3 palette cambiano solo i colori: la struttura è identica.

**Token** (`packages/tokens`, generati e testati):
- Spaziatura su griglia 4 px: `--space-1…16` (4, 8, 12, 16, 20, 24, 32, 40, 48, 64 px).
- Raggi contenuti, niente pillole: `xs` 4 px (indicatori), `s` 8, `m` 12 (bottoni, campi), `l` 16 (pannelli, gruppi di righe), `xl` 24 (vetro flottante); `full` solo per punti.
- Tipografia (Roboto Flex auto-ospitato, assi peso e larghezza): `eyebrow` 11 px maiuscoletto spaziato **solo** per l'etichetta di un dato, mai per il titolo di una sezione; `caption` 13; `label` 14 (bottoni); `body` 15; `input` 16 (niente zoom su iOS); `title-s` 16; `title` 18; `figure` 22; `headline` 26 (titolo di pagina, peso medio, colore neutro); `display` 44 (un dato chiave per schermata). Cifre tabulari per ogni dato; mono di sistema per equazioni e micro-dati.
- Vetro: `--color-glass-bar/-header/-sheet` (superfici traslucide derivate dalla palette), `--glass-filter` (saturazione 1,6 + blur 24 px), `--color-hairline` (filetto di luce), `--elevation-float` (solo ciò che sta sopra la pagina). Le altre due elevazioni sono `panel` (luce interna sul bordo alto, nessuna ombra) e `raised` (segmento scelto, bottoni pieni e tonali): ombre interne, mai sfumature di sfondo, così il contrasto resta misurabile. Un solo interruttore li rende **opachi** se manca `backdrop-filter` o con `prefers-reduced-transparency`. Test: testo e accento AA sul vetro sopra la superficie più scura **e** più chiara.
- Layout: `--layout-content` 46 rem (moduli), `--layout-wide` 76 rem (desktop), `--layout-rail` 4,5 rem, `--layout-sidebar` 16 rem, `--layout-topbar`, `--layout-navbar`, `--layout-bottom-inset` (spazio che la capsula occupa su telefono).

**Componenti condivisi** (`packages/ui`, ognuno con test tastiera e axe):
| Pattern | Regola |
|---|---|
| `PageHeader` | Sempre in cima: link «su» (solo nelle pagine di dettaglio) · titolo · sottotitolo · al massimo **un'azione** a fine riga. |
| `Section` | Gruppo titolato: titolo da 16 px a sinistra (non maiuscoletto), conteggio o un'azione testuale a destra. |
| `Card` | Pannello tonale a livelli: pagina `lowest` → pannelli `low` → annidati `container` → controlli `high/highest`. Nessun bordo. |
| `List` / `ListItem` | Righe a **slot fissi**: [icona] · testo primario/secondario · dato a destra (cifre tabulari) + nota · **una sola azione** a destra. Le righe sono tessere dello stesso gruppo separate da 2 px di pagina. Un link nel titolo rende cliccabile tutta la riga; l'azione resta un bersaglio a sé. |
| `ActionBar` | Ordine immutabile: distruttiva a sinistra (a parte), poi terziaria, secondaria, **primaria per ultima**. Su telefono i bottoni si dividono la larghezza; con `sticky` diventa un vassoio di vetro sopra la capsula finché il modulo è visibile. |
| `Button` | Altezza unica 44 px, raggio 12, si abbassa a 0,98 quando è premuto (`--press-scale`, 1 con «riduci movimento»): `filled` (una per vista), `tonal`, `text`, `danger` (colore d'errore sul testo, mai un blocco rosso). `IconButton` quadrato con nome accessibile e tooltip; `buttonClassName()` per i link che navigano. |
| `SegmentedControl` | Una scelta tra poche (periodo, vista, modo, lingua, palette) su radio nativi: frecce da tastiera, «n di m» letto dai lettori di schermo, segmenti a 8 px di distanza. |
| `Metric`, `MetricGrid`, `Facts` | Il numero come elemento visivo: etichetta, valore tabulare, unità in tono secondario, provenienza sotto. `display` per **un** dato chiave per schermata. `Facts` per coppie etichetta/valore allineate. |
| `Split` | Desktop: colonna principale + pannello laterale sticky (filtri, totale, modulo); telefono/tablet: il pannello viene prima. |
| `Disclosure` | Sezioni ripiegabili, **chiuse di default**, con conteggio e chevron. Non per i moduli di uso quotidiano (editor alimento: tre pannelli sempre in vista). |
| `Field` con `action` | Pulsante o link alla fine dell'input (Scansiona, Cerca, Applica): stessa linea e stessa altezza dell'input, non dell'etichetta; l'indicazione e l'errore stanno sotto la coppia; un'azione lunga scende sotto l'input invece di stringerlo (< 10 rem). |
| `Sheet` | Foglio modale (`<dialog>`: focus intrappolato, Esc, tocco sullo sfondo, focus restituito) in **tre parti fisse**: intestazione (titolo, riga «di cosa parla», badge, «Chiudi» a icona), corpo che scorre, **azioni sempre in vista** (`actions`, una `ActionBar` su un gradino tonale più alto: nessun filetto). Telefono: sale dal basso; da 600 px al centro. Il foglio è una **rotta** (`?sheet=…`): chi lo usa chiude con `navigate(closeHref)`; gli errori si dicono **dentro** il foglio (lo snackbar starebbe dietro). |
| `DayStrip` | Scelta di **un giorno** in una settimana: sette caselle (giorno breve, numero grande, nota «qui»), radio nativi (frecce, «n di m»), frecce di settimana con intervallo («2 nov – 8 nov»): ogni data è raggiungibile **senza date picker nativo**. Scelto = tono + peso + colore. Il giorno d'origine è disabilitato con la nota «qui». Nel modulo `features/training/WeekStrip.tsx` c'è la colla con il formato. |
| `DateField` | Giorno singolo, uguale in ogni browser e **nella lingua dell'app**: a riposo è scritto in parole («gio 5 nov 2026»); alla messa a fuoco diventa numerico nell'ordine della lingua (gg/mm/aaaa in it, mm/dd/yyyy in en; accetta anche `/ . - spazio`, anno a 2 cifre, ISO) e restituisce sempre `YYYY-MM-DD` (o `""`). Il tasto calendario (44 px, accanto al campo, mai sotto) apre **sotto il campo** un mese con salti mese/anno, «Oggi», «Ieri», ±1 giorno; frecce, PagEsù/PagGiù e Esc da tastiera (Alt+↓ dal campo). `min`/`max` disabilitano i giorni e l'errore è detto a parole all'uscita. Il selettore (`DatePicker`) è caricato a richiesta. Il formato (`DateFieldFormat`) viene dall'app: `useDateFieldFormat()` in `i18n/datefield.ts`. |
| `TimeField` | Ora in 24 h identica in ogni browser (l'input `time` nativo segue la lingua del browser: AM/PM e picker). Tastiera numerica, accetta «9», «930», «9.30», «18h05», restituisce «HH:MM» appena il testo è un'ora, sistema il testo all'uscita, errore annunciato se non è un'ora. `parseTime` è esportata e testata. |
| `Badge` | Etichetta piccola e quieta per origine/stato («intervals.icu», «Creato qui»); con `description` la frase di spiegazione è letta dopo il badge e mostrata come tooltip. Non è un bottone. |
| `Callout` | Nota che riguarda ciò che si vede (bloccato, modificato qui): blocco tonale con titolo facoltativo, al posto delle righe grigie sparse. |
| `ConfirmAction` | Azione distruttiva **in due passi nello stesso punto**: il bottone «Elimina» diventa la domanda con «Annulla» ed «Elimina»; il focus va su Annulla (la risposta sicura) e torna sul primo bottone se si annulla. Dopo l'azione resta comunque l'«Annulla» dello snackbar. |
| `Facts layout="grid"` | Dettagli come tessere: etichetta piccola in maiuscoletto sopra, valore in primo piano sotto; due colonne su telefono, fino a quattro da 600 px. Il layout `rows` resta per le liste a una riga. |
| `Section` (bordo) | Il titolo parte **sempre dal bordo sinistro della pagina o del foglio**, lo stesso delle schede e delle liste sotto (niente rientro di 4 px: `flush` non esiste più). L'azione a destra è sempre un bottone **testuale**: conserva i 44 px di bersaglio ma non allunga la riga del titolo (32 px per tutte le sezioni) e il suo rientro è annullato, così la parola finisce dove finiscono le schede. |
| `Snackbar` | Esito dell'ultima azione in una capsula di vetro sopra la navigazione, con «Annulla». Sul telefono, se la schermata ha un `ActionBar sticky`, si alza sopra la barra: non copre mai l'azione primaria. I tocchi massimi dei flussi quotidiani sono in `docs/UX_FLOWS.md`. |
| `EmptyState`/`ErrorState` | Pannello sobrio: titolo, perché, cosa fare; l'errore ha un segno e il titolo nel colore d'errore. |

**Navigazione** (`apps/web/src/shell/destinations.ts`, unica mappa per barra, rail, sidebar, tab e Ctrl+K):
- Cinque destinazioni (24/12/2026): **Oggi** · **Cibo** (Piano, Alimenti, Ricette, Dispensa) · **Spesa** · **Corpo** (Check-in, Progressi, Energia, Report) · **Allenati** (Settimana `/training`, Sessione `/workout` = la sessione dal vivo, Calendario, Registro, Massimali; il modulo gara è stato rimosso e `/training/race` porta alla Settimana). **Altro** (`/more`: Impostazioni, Account, Ripristino, Stile, Cerca) non è una destinazione quotidiana: sta nella barra in alto, accanto a Cerca (`MORE` in `destinations.ts`), sempre nello stesso posto; la barra bassa del telefono resta a cinque voci. Gli URL non cambiano. La pagina aperta è la più specifica (`currentPage`: `/training/log` è «Registro», non «Settimana»).
- Telefono: **capsula di vetro flottante** in basso (icona in un indicatore tinto quando attiva). Tablet/desktop: **pannello di vetro** a sinistra, **compattabile** con il pulsante vicino al logo (solo icone con nome accessibile e tooltip / icone + etichette + pagine della destinazione aperta); predefinito compatto su tablet ed esteso su desktop, la scelta resta sul dispositivo.
- Le pagine di una destinazione sono **tab in cima** quando la barra laterale non le elenca.
- Topbar di vetro su ogni schermata: marchio (telefono), stato «dati al sicuro», aggiornamento dell'app, Cerca (Ctrl K).

**Regole di composizione**: una sola azione piena per vista; le azioni stanno sempre nello stesso posto (intestazione per creare, barra azioni per il modulo, slot a destra per la riga); nessun link testuale colorato usato come azione; la provenienza di un prezzo si mostra solo quando è una stima (sul totale sempre); un numero compare una volta per schermata.

**Verifica**: `tools/e2e/tests/design-shots.spec.ts` fotografa ogni schermata a 390/820/1440 nelle 3 palette su dati sintetici (`E2E_SHOTS=<cartella>`), controllando che nulla scorra di lato. Nota: Chromium headless disegna male il blur a densità 2×, quindi le catture sono a 1×.

### Fogli e scelta del giorno (passata del 5/11/2026)
**Perché**: il foglio di un allenamento pianificato era una colonna lunga di controlli sullo stesso livello (etichette/valori distanti, cinque azioni con stili misti, segmented + chip che vanno a capo + date picker nativo mm/dd/yyyy + ora nativa), aperto in cima alla pagina invece che sopra di essa, senza riepilogo di cosa sarebbe successo.

**Regole** (valgono per ogni foglio nuovo o migrato; l'elenco dei fogli ancora da portare è in `docs/LEGACY_MAP.csv`, SNW-700…709):
1. Un foglio è un `Sheet`: titolo = cosa è, sotto una riga o dei `Badge`, «Chiudi» a icona; **mai** un pannello nella pagina e mai una colonna di controlli senza sezioni.
2. Il corpo è fatto di **sezioni con nome** (`Section`): prima ciò che l'elemento *è* (`Facts layout="grid"`, `Callout` per gli stati), poi ciò che si può *fare*, in fondo la **rimozione** a parte.
3. Azioni: nel piede sticky **al massimo due** bottoni, una primaria piena che **dice verbo e destinazione** («Sposta a gio 5 nov», disabilitata finché manca la scelta, con la frase «Scegli il giorno.» sopra) e una tonale (navigazione: «Cambia»). Niente terziaria: si chiude con la X, con Esc o con Indietro. La distruttiva sta nel corpo, in una sezione propria, dietro `ConfirmAction`.
4. Un giorno si sceglie con `DayStrip` (pochi giorni vicini) o `DateField` (qualsiasi data, anche lontana); un'ora con `TimeField`. Non si usano `input type="date|time"` nei fogli.
5. L'origine di un dato (intervals.icu, manuale) è un `Badge`, con la spiegazione nel punto in cui conta (qui: accanto a «Elimina»).
6. Movimento da token (`rise` dura `--motion-base`, zero con `prefers-reduced-motion`); sfondo oscurato dal token `--color-glass-header` (opaco con `prefers-reduced-transparency`); bersagli ≥ 44 px; il focus entra sul foglio (non su «Chiudi») e torna al controllo che lo ha aperto.

**Estensione (5/11, Piano pasti, Dispensa, Spesa)**: tutti i fogli di `features/mealplan` (aggiungi, voce, ho mangiato altra dose, ho mangiato altro, giorno, riempi i buchi, limiti), di `features/shopping` (riga: «Ho comprato altro» + prezzo; aggiungi alla lista) e di `features/pantry` (conto, acquisto, uso, spreco) sono `Sheet` con azione primaria che dice il verbo e la destinazione («Aggiungi a Cena», «Copia su ven 6 nov», «Registra in Spuntino», «Registra l'uso»). Il giorno è `DayPick` (DayStrip a settimane, in `features/mealplan`), il pasto `SlotPick` e le scelte brevi `SegmentedControl layout="fill"` (colonne uguali sull'intera larghezza, le parole lunghe vanno a capo nella colonna). Ogni foglio è una rotta (`?sheet=`; Spesa: `?sheet=row&food=` e `?sheet=add`; Dispensa: `?sheet=count|bought|used|waste`). Sul Piano settimanale i tasti copia/incolla/aggiungi del pasto compaiono al passaggio del mouse (sovrapposti all'angolo, senza riga propria) e restano sempre visibili al tocco.

**Estensione (10/11, Piano pasti: modelli, scarto, scorciatoie)**: i modelli di settimana sono due fogli rotta (`?sheet=templates` elenco + «Salva come», `?sheet=template&template=<id>` applica con `DayPick`, `SegmentedControl` «Sostituisci/Unisci», anteprima per giorno, rinomina con azione nello slot di `Field`, elimina con `ConfirmAction`; dopo l'eliminazione si torna al piano così l'«Annulla» dello snackbar resta raggiungibile). Lo scarto dai limiti è un blocco `Deltas`: un verdetto a parole su pastiglia tonale (`error-container` sopra, `tertiary-container` sotto, `secondary-container` nei limiti) con segno ▲ ▼ ✓ ? …, poi i limiti con numero col segno; mai solo colore. `Gaps` mostra il previsto e il mangiato una volta sola per fatto («Previsto e mangiato» se coincidono). Il foglio «Scorciatoie» (`?sheet=keys`) elenca i tasti in `<kbd>` dalla stessa lista che li gestisce. `Sheet` rende il corpo un tab stop quando scorre e non contiene nulla di focalizzabile (axe `scrollable-region-focusable`).

**Esempio**: `apps/web/src/features/training/WorkoutSheet.tsx` e `DaySheet.tsx`; i pezzi sono tutti nella pagina `/style` (sezione «Fogli e scelta del giorno»).

### Corpo dell'app (passata del 5/11/2026, seconda parte)
Stesso standard dei fogli applicato a Oggi, Check-in, Progress, Energia, Programma (Settimana, Registro, Massimali, Gara), Allenati, Impostazioni e Altro.
- **Un numero per scheda, una volta sola**: se la media coincide con l'ultimo valore (Oggi › Peso) si scrive «Come la media di 7 giorni», non lo stesso numero due volte. Eventuali variazioni stanno nella riga del valore (`Metric trend`).
- **Stati vuoti che spiegano**: un grafico con un solo punto non si disegna; una `Callout` dice perché e porta al gesto che serve (Progress › Peso). Le attese di dati (Energia) sono `Callout`, la spiegazione di cosa è la grandezza va sotto il numero, non sopra.
- **Moduli = `Sheet`**: Gara, Registro, Massimali e Obiettivi si aprono come fogli (rotta con `?sheet=add`), una sola azione primaria nel piede, la X/Esc/Indietro chiudono. Nessun «Annulla» ripetuto.
- **Azioni mai sovrapposte ai campi**: nel Check-in la barra azioni non è più sticky; il Benessere del giorno è una `Disclosure` (`open` quando contiene già valori) così «Salva» resta in vista.
- **Pezzi aggiunti a `@sinew/ui`**: `SegmentedControl` accetta `swatch` per opzione (pallino colore per le palette; l'etichetta resta il nome accessibile); `Disclosure` accetta `open` (parte aperta se contiene già qualcosa); i grafici arrivano a 34 rem.
- **Tab di area**: su telefono scorrono, il corrente si porta in vista e l'ultimo sfuma al bordo.


### Guscio e coerenza di tutta l'app (passata del 12/11/2026)
**Perché**: l'utente vedeva «cose disallineate in tutta l'app». Invece di correggere a occhio schermata per schermata, c'è ora un **guardiano di misura** (`tools/e2e/tests/consistency.spec.ts`) che scorre **tutte** le rotte di `routes.tsx` (e delle tabelle di funzione) a 390/820/1440 e fallisce, nominando la rotta e i numeri, quando:
- il bordo sinistro/destro del contenuto, la posizione del titolo (sinistra, dimensione, peso, distanza sotto la barra o sotto le tab), l'altezza e l'allineamento della barra superiore non sono identici tra le rotte (il riferimento è il valore più comune);
- un testo usa una dimensione fuori dalla scala tipografica dei token;
- il contenuto su desktop supera `--layout-wide` (nessun telefono allargato);
- c'è scroll laterale, un bersaglio < 44 px (i link dentro una frase sono ammessi, WCAG 2.5.8) o una violazione axe (contrasto compreso) in una delle 3 palette.
Una rotta nuova in `routes.tsx` senza URL di esempio (`SAMPLES`) fa fallire il test: nessuna schermata può sfuggire. Le rotte di altre aree con difetti noti sono elencate in `SMALL_TARGETS_PENDING` con l'id di backlog, solo per i bersagli.

**Regole nuove**
- **Larghezza di lettura**: le schermate che sono una colonna di moduli o liste (Altro, Account, Ripristino, Importa, Quarantena, intervals.icu, Bilancia, Cerca, 404) si dichiarano con `handle: { measure: "reading" }` nella rotta; la shell le legge (`useMatches`) e mette `data-measure="reading"` sul contenuto: su desktop `--layout-content`, allineato a sinistra col titolo (non centrato, per non spostare il titolo tra schermate). Le schermate dati (Oggi, Cibo, Corpo, Impostazioni a due colonne, Stile) restano `wide`. Non si usano più classi `.narrow` per pagina.
- **Titolo sotto le tab**: la distanza tra la barra (o le tab di area) e il titolo è la stessa con o senza tab (`.tabs` ritira il gap della griglia).
- **Impostazioni**: due colonne indipendenti su desktop (aspetto e dati del dispositivo / chiavi, fonti, dati, informazioni), una colonna su telefono; le palette sono `SegmentedControl layout="fill"` (colonne uguali, mai un chip da solo sulla seconda riga).
- **Cerca (`/go`)**: `listbox` > `group` > `option` (prima `ul`>`li` con ruolo listbox: due errori critici axe); le etichette dei gruppi sono allineate al campo.
- **Stati globali**: una schermata che non si apre (chunk non scaricato, errore di render) mostra `RouteError` dentro la shell (titolo, «I tuoi dati sono al sicuro», Riprova / Torna a Oggi) invece della pagina grezza del router; l'indirizzo inesistente ha titolo, spiegazione e via di ritorno. I testi stanno in `routes/route-messages.ts` (caricati con la schermata, non nel bundle iniziale).

**Ritmo verticale (12/11, misurato)**: lo spazio tra due blocchi impilati è un token `--space-*` (più la sliver da 2 px tra righe di lista e tra titolo e nota di una riga); mai un margine che si somma al `gap` del contenitore (36 px = 16 + 20). `rhythmProblems` in `tools/e2e/tests/support/layout-checks.ts` misura: gap fuori scala, vuoti > 64 px, contenitori vuoti con altezza, sezioni con titolo senza contenuto, titoli più vicini al blocco sopra che al proprio, doppio padding in una scheda (una `Disclosure` dentro una scheda usa `flush`), vuoto sopra la prima sezione; la esegue `design-audit-rhythm.spec.ts` su 24 schermate a 390/820/1440, con dati ricchi e vuoti. Il riepilogo del giorno (Piano pasti) ha colonne di cifre strette e un solo stato; il pasto ha un «+» e un «⋯» con nome (`?sheet=meal`), mai una fila di icone senza nome.

### Redesign 1b: Spesa, Check-in, Programma/Allenati, Energia (passata del 13/11/2026)
**Regole nuove, misurate da `tools/e2e/tests/support/layout-checks.ts` (`nestedTonal`, opzione `noNesting`) e dal ritmo in `design-audit-corpo`**
- **Niente scheda in scheda**: dentro una `Card` una nota è `Callout flat` (senza blocco tonale: titolo forte e testo). Il blocco tonale resta per le note fuori da un pannello (fogli, pagina).
- **Un numero protagonista per scheda, i componenti come `Facts layout="grid"`** (Energia › Fabbisogno fattoriale: Riposo, Movimento, Esercizio, Digestione; provenienza una volta sola nel `Metric`); le cifre non stanno dentro le frasi. Fonti e avvertenze (sessioni stimate, codici Compendium, errore) in una `Disclosure flush` chiusa.
- **Colonne indipendenti** per schede di altezza diversa (Energia a 820/1440: due colonne `grid`, niente righe allineate che lasciano buchi). `Card` tiene il contenuto in alto (`align-content: start`): una scheda allungata dalla riga non spalma più i suoi blocchi.
- **Una azione per riga, con nome**: Massimali ha il cestino a icona («Elimina «5 km»») con «Annulla» dello snackbar al posto di un «Gestisci» ripetuto; il Check-in corregge toccando la riga (il giorno è il bottone, nome «Correggi gio 12 nov») invece di «Correggi» su ogni riga. Una riga con un bottone nel titolo e una descrizione non impone i 44 px al bottone: il bersaglio è la riga.
- **Riga della spesa a due righe al massimo**: «500 g · Servono 240 g, la dispensa ne copre 100 g»; il badge «aggiunto a mano» sta sulla riga del nome.
- Il suggerimento di trascinamento (Programma) compare solo con mouse (`hover: hover` e `pointer: fine`); il giorno senza durata nota non scrive «?».

### Redesign 3b: Corpo residuo (passata del 13/11/2026)
**Regole nuove, misurate** (`design-audit-3b.spec.ts` con `liveTrayProblems` e l'opzione `largeControls` di `layoutProblems`, tutte in `support/layout-checks.ts`)
- **Modo focus**: una rotta può dichiararsi `handle: { focus: true }`; su telefono la barra di navigazione e le schede in alto spariscono e restano solo la sessione e il suo comando (la via d'uscita è «Termina» della schermata). Oggi solo `/workout/live`; tablet e desktop tengono la navigazione.
- **Workout Live in corsa: un solo gesto grande**. Sopra, una riga di stato (Tempo, Fasi fatte, Giri) con la barra di avanzamento dell'allenamento; poi la fase (serie con due contatori grandi, oppure il numero del recupero/intervallo); sotto, un vassoio ancorato in basso: il gesto primario alto almeno 64 px e largo due terzi, accanto quello che ferma il tempo (Pausa), e una riga quieta con «Termina», «Annulla l'ultima» e, se serve, «Salta». Niente scheda attorno alla fase e niente doppia barra di azioni.
- **Controlli grandi dichiarati**: i pulsanti del Live (64–96 px) sono una scelta; l'audit non li chiama «bottoni dispari» (`largeControls`) ma verifica che il primario sia ≥ 64 px, più largo di ogni altro del vassoio e dentro il viewport.
- **Riepilogo dell'allenamento**: il tempo in `Metric` display e sotto `Facts` a righe (Recuperi, In pausa, Totale), non una griglia di schede dentro una scheda.
- **`GapList` (`@sinew/ui`)**: «cosa manca» è una sola lista quieta (titolo-link, righe di spiegazione, chevron, conteggio nel titolo); Progress › Da completare e Report › Ancora vuoto la usano; non rende niente se non manca nulla. Il vecchio codice duplicato è stato cancellato.
- **La scadenza di un obiettivo non usa il campo data nativo**: scelte tonde come `Chip` («Nessuna scadenza», «4/8/12 settimane») e `DayStrip` (con il nuovo `min`) per scegliere il giorno.
- **Un gesto secondario sta sotto l'azione primaria**: Check-in › «Salta oggi» è una `QuietRow` sotto «Salva» (Salva resta la prima cosa sotto il modulo, sopra la piega su telefono).
- **Un solo livello di schede** (24/12/2026): le pagine di Allenamenti (Settimana, Registro, Massimali) sono ora schede della destinazione Allenati; la pista segmentata interna non esiste più.
- La legenda del calendario scorre in riga e va a capo (nessuna colonna con una voce orfana); ogni riga del foglio del giorno ha il suo segno a sinistra (anche «Aggiungi il check-in»). Impostazioni: un solo rigo che spiega lingua, colori e movimento ridotto; i «Dove trovo…» dentro una scheda sono `flush` (stesso margine sinistro dei campi).

### Redesign 2b: Corpo e Impostazioni (passata del 13/11/2026)
**Regole nuove, misurate** (`design-audit-corpo.spec.ts`, anche con un carattere di ripiego più largo: le righe di una lista restano uguali qualunque sia il font della macchina)
- **Cosa non si può ancora mostrare è una riga, non una scheda**: Progress › «Da completare» e Report › «Ancora vuoto» (titolo-link, una riga su cosa manca, chevron) al posto di schede vuote con bottone. Le schede restano solo dove c'è un dato.
- **Righe a slot fissi, robuste al font**: una lista di righe «uguali» ha gli stessi slot in ogni riga (Gara › sforzi: titolo + una descrizione; l'indicazione «usato per la previsione» sta nella descrizione, non in uno slot valore che va a capo solo in alcune righe). Una descrizione uguale al titolo («Recupero / Recupero») non si scrive.
- **Il dato protagonista ha il suo campo**: Check-in › Peso è un campo grande con − e + da 0,1 kg (parte dall'ultima pesata); grasso e nota stanno sotto, in coppia.
- **Cifre dentro le frasi no**: Energia › Osservato e Obiettivo usano `Facts` (finestra, pesate, giorni con pasti, peso a settimana, incertezza, suggerito, tua scelta); il riposo del fattoriale rimanda alla scheda «A riposo» invece di ripetere il numero.
- **Un record è una rotta**: Massimali › riga = link al foglio `?sheet=record&subject=&kind=` (valore, data, origine, storico, elimina in due passi); niente cestino per riga.
- **Script (Allenati)**: area di testo di 4 righe che cresce con il testo (`field-sizing: content`, max 40 dvh) così l'anteprima sta sopra la barra «Avvia»; lo stato vuoto non ripete il suggerimento.
- **Un link testuale colorato non è un'azione**: in intervals.icu › Collegamento il campo viene prima, «Dove trovo ID e chiave» è una sezione ripiegabile con un bottone tonale; la testata mostra «Collegamento» solo a connessione fatta e ha la freccia verso Impostazioni.
- La legenda del calendario è una griglia (colonne uguali, voci su una riga); in un Report con numero dispari di schede l'ultima prende tutta la riga.

### Redesign 2a: Cibo (passata del 13/11/2026)
**Regole nuove, misurate da `tools/e2e/tests/redesign-food.spec.ts` (con `listBarShape` e `quietGesture` in `layout-checks.ts`)**
- **Una sola barra per ogni lista ricercabile** (`ListBar` in `@sinew/ui`; Alimenti, Ricette, Dispensa): campo di ricerca con lente (nome accessibile = etichetta, mai ripetuta come testo), sotto i filtri come `Chip` in una riga, poi una riga con ciò che si vede (conteggio o suggerimento, annunciato) a sinistra e l'**ordine** a destra come un solo `select` nativo compatto. Niente più «Ordina e filtra» a scomparsa, segmenti per l'ordine, pannello laterale dei filtri in Dispensa, bottone accanto al campo. Chi serve fonti esterne (Open Food Facts) lo offre come **ultima riga della lista**, non come bottone del campo.
- **Gesto secondario = `QuietRow`**: una riga nel tono secondario con chevron e area di tocco a tutta riga («Ho mangiato altro», «Imposta i limiti», «Registra peso»). Mai una parola in grassetto a destra del titolo (si legge come un dato). L'azione primaria di una schermata non è mai una `QuietRow`.
- **Giorno vuoto del Piano**: il pannello dice «Niente in programma» una volta sola (niente trattini al posto di kcal e macro; i pasti sotto invitano già ad aggiungere).
- **Barra del Piano su telefono: due righe**: vista (Giorno/Settimana) con «Riempi i buchi» e «Modelli» (glifo con nome accessibile) sulla prima, date sulla seconda; da 40 rem le parole di «Modelli» tornano visibili.
- **Oggi › Peso**: la media a 7 giorni è un `Facts layout="grid"` (etichetta, valore, «n pesate» con provenienza «derivato»); quando coincide con l'ultimo peso lo dice («Come l'ultimo peso»). Registrare il peso è una `QuietRow`.
- **Ricetta**: «Rimuovi» di un ingrediente è un'icona cestino con nome accessibile («Rimuovi Pasta»).

### Redesign 3a: Cibo, quello che la 2a non aveva ridisegnato (passata del 13/11/2026)
**Regole nuove, misurate da `tools/e2e/tests/redesign-food-3a.spec.ts` (con `insidePanel`, `fillOf`, `stickyHolds` in `layout-checks.ts`)**
- **Una tabella, una intestazione** (I tuoi limiti): «Minimo» e «Massimo» si scrivono una volta; ogni nutriente è una riga (regione con il suo nome) con due campi il cui nome accessibile resta «Minimo»/«Massimo» (`Field hideLabel`, additivo in `@sinew/ui`). Il foglio Quote non ripete il titolo come intestazione di sezione.
- **Il foglio apre sulla destinazione che già conosce**: Aggiungi al piano e «Ho mangiato altro» mostrano giorno e pasto nel sottotitolo e li lasciano in una `Disclosure` («Cambia giorno o pasto») chiusa, aperta solo se non si è toccato un pasto; la voce del piano tiene «Sposta in un altro pasto» e «Altre azioni» (blocca, salva come ricetta, rimuovi) in due `Disclosure` invece di cinque sezioni con titolo.
- **Riempi senza limiti**: l'azione primaria del foglio è «Imposta i limiti» (non un «Aggiungi 0» spento) e il link nella frase sparisce.
- **Barra del Piano su tablet: una riga** (vista 12 rem, date, «Riempi i buchi» e il glifo «Modelli»); la parola di «Modelli» torna da 64 rem. Glifo dedicato `template` (finestra con testata e colonna), al posto della copia generica.
- **Editor Alimento/Ricetta**: il vassoio mobile del telefono porta solo «Salva» (e «Scarta le modifiche» se serve); «Elimina» e «Duplica» stanno in un pannello proprio in fondo con la frase sulle conseguenze accanto (mai una frase fuori da ogni scheda). Ingressi foto: due pulsanti tonali compatti in testa (Foto o galleria, Compila con AI); «Foto dell'etichetta» e «Aggiungi foto» sono azioni quiete (testo).
- **Foto/scan e revisione**: una colonna larga quanto la fotocamera (`--layout-content`), mai un pulsante lungo tutto il desktop; gli avvisi della revisione sono `Callout`, non schede tonali.


## Icone e marchio (24/12/2026)
**Un solo set, un solo componente**: `apps/web/src/icons/Icon.tsx`. Nessun `<svg>` inline in una schermata (fanno eccezione i grafici e i segni del calendario, che sono dati disegnati, non icone). Regole di disegno:
- Griglia **24 px**, 2 px di margine, **tratto 1,75**, terminali e giunti arrotondati, angoli 1 (oggetti piccoli) o 2 (cornici), solo contorni, `currentColor`. Un glifo = **un solo path**.
- `size` 16, 20 o 24: il tratto cresce al ridursi della dimensione (`1,75·24/size`), così il peso visivo non cambia.
- Un glifo dice **cosa fa**, non che «è una cornice»: il vecchio glifo generico dei Modelli (cornice con tabella) è diventato `week` (le sette colonne di un modello di settimana). Aggiunti `swap` (due frecce opposte, per scambia pasto), `clear` (righe barrate, svuota), `copy`, `supplement` (capsula), `flag` (gara), `refresh` (era disegnato a mano nel pulsante di aggiornamento).
- Un tasto a sola icona ha sempre nome accessibile e tooltip (`IconButton`); mai una fila di icone senza nome.
- Fuori da `Icon` restano, dichiarati, i pochi glifi dentro `packages/ui` (chiudi, frecce del DayStrip, lente, caret, ✓ ✕ della revisione AI): ora con lo stesso tratto 1,75; l'unificazione completa è SNW-2230.
**Marchio**: componente `Mark` (`apps/web/src/brand/Mark.tsx`), tre misure (`s` barra, `m` pannello, `l` schermata), colore primario della palette. Barra in alto e rail: marchio + «Sinew»; Impostazioni → Informazioni: marchio `m`, nome e versione; pagina non trovata: marchio `l`. Un solo posto grande per schermata, mai ripetuto. Dettagli in `docs/BRAND.md` §7.

## Andamenti e confronti di periodo (25/12/2026)
Misurate da `tools/e2e/tests/design-audit-insights.spec.ts` (comprese le scritte dei grafici: mai sovrapposte, mai fuori dal disegno).
- **Una riga di confronto** = nome, giorni registrati sul totale, valore di prima; a destra il valore e sotto la differenza. La differenza si calcola **sui numeri come sono scritti** (71,6 contro 72,1 dice −0,5), sparisce sotto 3 giorni registrati su 7 («pochi giorni») e non ha un colore di giudizio.
- **Due periodi, un solo asse**: linea piena con cerchio per adesso, tratteggio con quadrato per prima, sulle stesse date. A 28 giorni ogni punto è la media di 7 giorni, a 12 settimane la media della settimana: i giorni singoli sovrapposti non si leggono.
- **Tabella per tutti**: `tableLabel` (obbligatorio su `LineChart` e `BarChart`) mostra la tabella in una `Disclosure` chiusa; mai due volte. Vale in ogni schermata che ha un grafico.
- **Un valore alla volta, mai solo con il mouse**: il disegno è focalizzabile; tocco, mouse sopra, frecce, Home/End scelgono un punto e Esc lo toglie. Il valore è scritto in una riga sotto il grafico (`aria-live`, testo di partenza = `hintLabel`), non in un tooltip; sul disegno restano un cursore tratteggiato e un cerchio per serie (o il contorno della barra).
- **Periodo a mano**: due campi data sotto il selettore, errore accanto al campo e indirizzo invariato finché la coppia non è valida; fino a 180 giorni; la terza linea «un anno prima» (tratteggio punto-trattino con rombo) sulle stesse date.
- **Etichette sotto le barre a passo costante** (`steppedIndices`), con l'ultima sempre presente.

## Tablet e desktop: griglia e regole (25/12/2026, SNW-4900)
**Perché**: a 820 e 1440 px alcune schermate erano il telefono allargato (righe da 1100 px con il nome a sinistra e la cifra all'estremo opposto, paragrafi da 140 caratteri, una colonna sola su un iPad). Misurato da `tools/e2e/tests/wide-layouts.spec.ts` (con `longLines`, `stretchedRows`, `columnHoles` in `support/layout-checks.ts`) su 13 rotte, nelle 3 palette per axe.

| | Telefono < 600 | Tablet 600–1100 (iPad Air 4: 820) | Desktop ≥ 1100 (1440) |
|---|---|---|---|
| Navigazione | capsula in basso | rail compatta a sinistra + tab di destinazione in alto | sidebar con le pagine della destinazione |
| Colonne | 1 | 1; **2** per schede corte (Oggi) e per lista + pannello (Spesa) | 2 (`Split`: principale + pannello sticky 20–24 rem) |
| Larghezza contenuto | tutta | tutta fino a `--layout-wide` | `--layout-wide` (76 rem); schermate di moduli/liste a `--layout-content` (46 rem, `measure: "reading"`) |
| Testo | – | un paragrafo non supera `--layout-measure` (72 ch, regola `p` in `base.css`) | idem |
| Liste da sfogliare | righe a tutta larghezza | righe a tutta larghezza | **due colonne di righe da 80 rem** (`List wide`: Alimenti, Ricette, Dispensa) |
| Pollice / mouse | bersagli 44 px, azione in basso | 44 px; la rail sta sul bordo (pollice) | 44 px; scorciatoie da tastiera, Ctrl K |

**Pezzi `@sinew/ui` (additivi, solo CSS responsive)**: `Split tiles` (da 600 a 1100 px la colonna principale è a due tessere; una tessera dispari prende tutta la riga, mai una scheda con un buco accanto), `Split tablet` (pannello a destra già da 600 px, 17–18 rem: sotto, il selettore 3/7/14 giorni va a capo), `List wide`. Ogni schermata resta una rotta con il suo URL: nessun pannello affiancato nasconde una rotta.
**Soglie misurate**: ≤ 100 caratteri per riga di paragrafo, ≤ 420 px tra testo e cifra di una riga, ≤ 260 px di differenza di altezza tra colonne affiancate (esclusi i `Split`, dove il pannello è più corto per scelta), bordo sinistro del primo blocco = bordo del titolo, niente scroll laterale, axe pulito.
**Difetti noti non risolti (backlog)**: SNW-4905 Progressi a 1440: la scheda Obiettivi è molto più bassa del grafico accanto (buco di ~230 px; in `PENDING_HOLES` del test); SNW-4906 Allenati › Settimana a 820/1440: sette righe da una parola su tutta la larghezza (servono due colonne o una riga compatta); SNW-4907 master/detail Alimenti ↔ scheda alimento e Ricette ↔ ricetta su desktop (lista a sinistra, dettaglio a destra, ognuno la sua rotta) non fatto; SNW-4908 Piano › Settimana a 820 non misurato per le tessere dei pasti.
