# BRAND — naming e concept di identità

Anteprima: `docs/brand/brand-preview.html`. **Scelta dell'utente (27/10/2026): Sinew.** Gait e Assay restano documentati come alternative scartate. Resta aperta la verifica formale del nome (TMview/USPTO/WIPO); l'utente non prevede di registrare il marchio.

## 0. Cosa è cambiato rispetto al primo giro

Le risposte dell'utente (F1–F7) hanno cambiato i vincoli: **ritirati Orma, Nerbo e Cardine** (nomi italiani, tema chiaro, palette con blu/teal) e si riparte da questi vincoli:

| Vincolo | Origine | Effetto |
|---|---|---|
| Nome **inglese e breve** | F6 | 4–6 lettere, parola inglese reale |
| **Solo tema scuro** | F3 | Un solo tema da curare; i token restano predisposti per un eventuale chiaro, ma non lo costruiamo |
| **Niente blu**, né blu scuro, né sfumature blu in dark mode, né blu come colore d'interfaccia | F2 | Seed non blu; superfici neutre **calde** (tinta tra 25° e 140°, nessuna nella fascia blu 200–280°: verificato con l'algoritmo HCT) |
| **Accento "come lo vuole Material Design"** | F4 | Ruoli colore generati con l'algoritmo ufficiale di Material 3 (*Material Color Utilities*, HCT) da **un seed** per concept: `primary`, `secondary`, `tertiary`, contenitori, 5 livelli di `surface-container`, `outline`, ecc. |
| **Tecnico/sobrio** | F5 | Tipografia neutra e precisa, movimento corto, nessuna decorazione |
| Riferimenti: **app Google e Samsung** per organizzazione, usabilità, velocità; **intervals.icu** bello tecnicamente ma con grafica brutta | F1 | Direzione: ordine e chiarezza di Material 3 / One UI con la serietà tecnica di intervals.icu, senza il suo aspetto trascurato |
| Niente marchio registrato | F7 | Nome a basso rischio, nessuna spesa |

Una nota sul "solo scuro": è una scelta valida e più semplice da portare a livello alto. Unico limite concreto: in pieno sole un'interfaccia scura è meno leggibile. Se un giorno servisse un chiaro, il sistema a token lo permette senza riprogettare (lo aggiungeremmo come estensione, non ora).

## 1. Avvertenze sul naming

- **Verifica marchi: preliminare e NON legale.** Ho cercato ogni nome negli store e sul web. Per **Sinew, Gait e Assay non ho trovato app fitness/nutrizione omonime**. Una ricerca web non sostituisce TMview/USPTO/WIPO: **non avendo budget per un marchio (F7)**, il rischio che accetti è quello di dover cambiare nome se qualcuno lo contesta; per questo preferisco nomi con significato comune e cerco di non toccare marchi noti.
- **Scartati dopo la ricerca (esistono app omonime o molto vicine):** *Tempra* (Tempra Studio, Health & Fitness), *Alveo* (Alveos One), *Askesis* (habit tracker), *Alloy* (Alloy Personal Training, app di coaching), *Heft* (strength tracker), *Gauge* (**Gauge: AI Sport Fueling**, per atleti di endurance: sovrapposizione diretta), *Tare* (**Tare – Nutrition Tracker**), *Kern* (Kernwerk, app fitness tedesca; inoltre Kern & Sohn produce bilance, da verificare), *Ergon* (componenti bici, conoscenza mia da verificare).
- **Rischio residuo comune:** nomi non ancora indicizzati o depositi recenti.

## 2. Sistema colore (uguale per tutti: come lo vuole Material)

Per ogni concept un solo seed; tutto il resto è derivato. Rapporti di contrasto calcolati sulla palette generata (WCAG):

| | Primary / surface | On surface / surface | On surface variant / surface | On primary / primary | Outline / surface |
|---|---|---|---|---|---|
| Sinew | 10,9:1 | 14,3:1 | 10,9:1 | 7,8:1 | 5,8:1 |
| Gait | 10,9:1 | 14,3:1 | 10,9:1 | 7,7:1 | 5,9:1 |
| Assay | 10,9:1 | 14,4:1 | 10,9:1 | 7,7:1 | 5,8:1 |

Tutti sopra AA (4,5:1 per il testo, 3:1 per i controlli). **Il colore resta semantico** (stato, provenienza, obiettivo), mai decorativo; l'errore usa il rosso di Material (`#FFB4AB`) e **non** coincide con nessun accento (verificato: nessun seed in zona rosso-rosa).

## 3. Concept A — **Sinew**

**Nome.** *Sinew* = tendine; per estensione forza e resistenza ("sinews of an athlete"). 5 lettere, inglese, suona tecnico e atletico.
**Idea.** Il tessuto che trasforma lo sforzo in movimento; due fibre che si intrecciano in una: allenamento e nutrizione, corsa e calisthenics, un solo sistema.
**Segno.** Due tratti a S che si incrociano come una fibra ritorta; una fibra è bianca, l'altra nel colore primario. Funziona a 16 px e come icona adattiva.
**Colore.** Seed rame `#B8641F` → primary `#FFB786`, container `#723600`, superficie `#18120F`. Caldo, secco, tecnico.
**Tipografia.** **Roboto Flex** (variabile, assi di larghezza e peso: ideale per tabelle fitte e titoli espressivi; è la famiglia di riferimento di Material).
**Forma.** Raggi generosi alla Material 3 (28 px sui contenitori grandi), pillole per azioni, movimento a molla corto.
**Perché.** È il concept più vicino al riferimento dell'utente "app Google": familiare e ordinato ma con un segno proprio.
**Rischio.** Parola poco comune per chi non la conosce; il segno somiglia a una X se ridotto troppo: si disegna a mano.

## 4. Concept B — **Gait**

**Nome.** *Gait* = andatura, schema del passo. 4 lettere, la più breve; concetto tecnico dello sport (corsa, biomeccanica).
**Idea.** Una traccia di passi che crescono verso il successivo: ritmo, passo, progresso.
**Segno.** Tre impronte ovali in scala crescente lungo una diagonale; le prime due in bianco attenuato, l'ultima nel primario. Come animazione di caricamento: i tre passi si accendono in sequenza.
**Colore.** Seed ambra `#C99A1B` → primary `#F2BF42`, container `#5B4300`, superficie `#16130E`; terziario verde salvia. Il giallo-ambra su fondo scuro è il più leggibile dei tre.
**Tipografia.** **Geist** (e Geist Mono per i dati): stretta, tecnica, molto leggibile in tabella.
**Forma.** Raggi medi (20 px), densità un po' più alta: adatta al planner settimanale da PC.
**Perché.** Il più "tecnico/sobrio", vicino alla seriosità di intervals.icu ma con grafica curata.
**Rischio.** Evoca la corsa più delle altre discipline (calisthenics, forza); *gait* è anche un termine clinico ("gait analysis").

## 5. Concept C — **Assay**

**Nome.** *Assay* = analisi della composizione di una sostanza (in laboratorio). 5 lettere; richiama la parte scientifica (composizione corporea, nutrienti, formule con fonti).
**Idea.** Misurare ciò che c'è davvero. Un'app con il rigore di un laboratorio e l'aspetto di un prodotto Google.
**Segno.** Un recipiente graduato (capsula verticale) con un livello di riempimento nel colore primario e due tacche di scala. Il livello può animarsi come indicatore.
**Colore.** Seed muschio `#5E8C3A` → primary `#A2D579`, container `#265101`, superficie `#121410`; terziario azzurro-grigio (da usare con parsimonia: è l'unico accento vicino al blu e si può escludere dal sistema). Verde = nessuna stonatura con lo stato "errore".
**Tipografia.** **IBM Plex Sans** + **Plex Mono** per i dati: caratteri da strumento scientifico.
**Forma.** Raggi piccoli-medi (16 px), massima sobrietà.
**Perché.** Il più coerente con il mandato scientifico dell'utente (PubMed, provenienza dei dati) e con "tecnico/sobrio".
**Rischio.** Il verde può ricordare "app fitness generica"; la parola è meno immediata.

## 6. Confronto

| | Sinew | Gait | Assay |
|---|---|---|---|
| Carattere | Caldo e deciso | Teso, ritmico | Scientifico, pulito |
| Accento | Rame | Ambra | Muschio |
| Font | Roboto Flex | Geist | IBM Plex |
| Densità | Media | Alta | Media |
| Vicinanza ai riferimenti (Google/Samsung) | **Alta** | Media | Media |
| Tecnico/sobrio | Buono | **Ottimo** | **Ottimo** |
| Rischio nome | Basso | Basso (termine clinico) | Basso |

**Mia raccomandazione:** **Sinew** se vuoi che l'app sembri un prodotto Google curato con un'anima sportiva; **Assay** se vuoi che il rigore scientifico sia il tratto distintivo. **Gait** è la più sobria ma la più legata alla corsa.

## 7. Principi comuni (dalle regole dell'utente)

- Un accento per tema; colore solo semantico; nessun bordino decorativo; superfici tonali a 5 livelli (come Material 3); ombre minime.
- Numeri tabulari; un numero compare una sola volta per schermata; sezioni ripiegabili chiuse di default.
- Icone proprietarie su griglia 24 px (un solo set).
- Movimento solo da token, `prefers-reduced-motion` rispettato.
- **Organizzazione ispirata ai riferimenti:** navigazione chiara e prevedibile (barra inferiore su telefono, rail su tablet/PC), azioni principali sempre nello stesso punto, risposta immediata: le qualità che apprezzi nelle app Google e Samsung diventano **metriche misurate** (tocchi per azione, tempo di risposta).
- **"Aprirla meno"** (G6): l'app deve chiedere meno, non di più: dati presi in automatico (bilancia, intervals.icu), moduli precompilati dalle abitudini dell'utente, conferme a un tocco, niente schermate intermedie.

## 8. Prossimi passi
1. Logo SVG definitivo (positivo, negativo, monocromo), icone app 192/512/maskable, favicon, schermata di avvio: in R5.
2. Script dei token da seed (Material Color Utilities) e style guide navigabile: in R5.
3. Eventuale verifica formale del nome prima di registrare dominio o store.


## 7. Marchio e icone definitivi (24/12/2026)

L'utente ha detto «disegna tu». Il nome è Sinew (§3); qui la direzione grafica adottata. Sorgente unica della geometria: `apps/web/src/brand/mark.ts`; tutti i file derivano da lì con `node tools/brand/generate.mjs` (Chromium, nessun raster come sorgente).

### Concetto
Il tendine è **la cosa che trasmette la forza dal muscolo all'osso**: una fibra tesa, ancorata ai due capi. Il marchio è una **S disegnata con un solo tratto continuo** che finisce in due code orizzontali: le code sono i punti d'attacco, la curva centrale è la fibra sotto carico. Un solo gesto, nessuna decorazione: «una cosa sola», come i dati dell'app (cibo, corsa, forza e corpo nello stesso motore).

### Geometria
- Griglia **64 × 64**, centro (32,32). Due semicerchi tangenti di **raggio 10** (centri (32,22) e (32,42)), code orizzontali di **14** (da x=32 a x=46 in alto, da x=32 a x=18 in basso). Percorso: `M46 12H32A10 10 0 0 0 32 32A10 10 0 0 1 32 52H18`.
- **Tratto 6** (≈ 9,4% del lato), terminali e giunti **arrotondati**: coerente con il tratto 1,75/24 delle icone dell'interfaccia (7,3%) ma un poco più pieno perché è il segno principale e deve reggere a 16 px.
- Spazio libero: il segno occupa 28 × 40 unità + tratto; massimo raggio dal centro 27,4 unità. Nelle icone viene scalato a 0,93 perché resti **dentro il cerchio dell'80%** (zona sicura delle maskable). Nei file «liberi» (marchio solo) e nel badge è scalato a 1,35.
- Colore: **primario della palette** (nell'interfaccia segue la palette scelta, tramite `currentColor`); nei file (icone, og-image) è il primario della palette predefinita *forest* `#71dba1` su superficie `#111412`, letti da `packages/tokens/tokens.css` dallo script. Nessun blu; il test `brand.test.ts` lo controlla sull'SVG.
- Versione monocromatica: `docs/brand/mark-mono.svg` (`currentColor`) e `apps/web/public/badge-96.png` (bianco su trasparente, per le notifiche, che l'OS tinge).
- **Wordmark**: «Sinew» in Roboto Flex (peso 620 nell'og-image, `--font-weight-strong` nell'interfaccia), tracking stretto, caratteri minuscoli dopo la S maiuscola. È testo vivo, non un tracciato (SNW-2231).

### Alternative scartate
1. **Due fibre intrecciate** (idea del primo giro, §3): a 16 px diventa una X o una macchia; due colori in un'icona da 16 px non si leggono e raddoppiano i casi da collaudare per palette.
2. **Monogramma «S» in font** dentro un tondo/quadrato: è il segnaposto che sostituiamo; sembra un'app qualunque e dipende dal font.
3. **Nodo/treccia di tre capi** (cibo, corsa, forza): bello come illustrazione, ma non è un segno da icona (troppo denso, nessuna lettura a 16 px) e fissa tre discipline nel logo mentre l'app ne avrà altre.

### Cosa è prodotto
| File | Uso |
|---|---|
| `icon.svg`, `favicon.ico` (16/32/48) | scheda del browser |
| `icon-192.png`, `icon-512.png` | manifest, `purpose: any` (tessera con angoli arrotondati, angoli trasparenti) |
| `icon-maskable-192/512.png` | manifest, `purpose: maskable` (pieno lato, segno nel cerchio dell'80%) |
| `apple-touch-icon.png` (180) | iOS, pieno lato opaco (iOS arrotonda) |
| `badge-96.png` | badge/icona delle notifiche |
| `og-image.png` (1200×630) | anteprima del link (meta `og:`) |
| `docs/brand/mark.svg`, `mark-mono.svg` | sorgenti liberi |
La schermata di avvio è la **shell** stessa (barra con marchio e parola già al primo paint, nessuna immagine da scaricare): l'LCP non cambia. Le schermate di avvio iOS dedicate sono in backlog (SNW-2232).

### Verifiche fatte e non fatte
Fatte: zona sicura maskable misurata **sui pixel** dallo script (il pixel più lontano sta al 40,0% del lato dal centro: limite 40%); leggibilità a 16 px guardata ingrandita; dimensioni dei PNG e voci dell'ICO nel test. **Non verificate**: resa su iOS/iPad reale e sulle maschere dei launcher Android (cerchio, squircle, goccia) su dispositivo; icona «tematica» Android 13+ (SNW-2234).
