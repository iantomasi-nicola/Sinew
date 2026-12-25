# ACCESSIBILITY — cosa è verificato e cosa no (audit a11y + traduzioni, 24/12/2026)

Obiettivo: WCAG 2.2 AA nei flussi principali, italiano + inglese. Questo file dice **cosa è provato da un controllo automatico**, **cosa è stato guardato a mano**, e **cosa manca** (collaudo reale con screen reader).

## Verificato in automatico (in CI)
| Area | Controllo | Dove |
|---|---|---|
| Traduzioni | Ogni catalogo (`*messages.ts`, 28+, trovati da soli) ha le stesse chiavi in it/en, nessun testo vuoto, stessi `{segnaposto}`, coppie `.one`/`.other` per i plurali con conteggio, nessuna parola italiana nell'inglese né inglese funzionale nell'italiano, nessuna frase identica nelle due lingue (salvo nomi propri) | `apps/web/src/a11y/translations.test.ts` |
| Errori leggibili | Nessun testo di catalogo con `{reason}/{message}/{detail}/{cause}/{error}` fuori da un elenco rivisto; nessuna schermata stampa `state.message` o `error.message` grezzi | `apps/web/src/a11y/technical-text.test.ts` |
| Contrasto | Rapporto numerico (WCAG) in tutte e 3 le palette: testo 4,5:1, controlli 3:1, vetro su sfondo scuro/chiaro, **chip e badge tonali** (primario su riempimento accento, testo secondario su riempimento neutro) su ogni superficie, **placeholder**, **anello di focus** (3:1) | `packages/tokens/src/tokens.test.ts` |
| Più contrasto | `@media (prefers-contrast: more)`: bordi e riempimenti rinforzati, vetro opaco | `packages/tokens/src/generate.ts` (test omonimo) |
| Movimento ridotto | `prefers-reduced-motion` azzera le durate (token) e nessuna animazione infinita resta attiva | token + `tools/e2e/tests/a11y-audit.spec.ts` |
| Ogni schermata (25 rotte × 390/820/1440) | un solo `h1`, un solo `main`, `lang` del documento corretto, titolo non vuoto, link «Vai al contenuto», axe senza violazioni, **anello di focus visibile su ogni controllo raggiunto con Tab** (anche sul `::after` delle righe), testo al **200 %** senza scorrimento laterale | `a11y-audit.spec.ts` |
| **Tutte** le rotte (anche quelle con parametri, stesso elenco di `consistency.spec.ts`) a 390 px con testo al **200 %** (WCAG 1.4.4) e a 320 px con testo normale (reflow, WCAG 1.4.10): nessuno scorrimento laterale del documento, nessun testo nascosto da `overflow`, nessun controllo sovrapposto a un altro | `a11y-text-200.spec.ts` |
| Lingua del documento | `html[lang]` segue la lingua scelta e resta dopo il ricaricamento | `a11y-audit.spec.ts` |
| Tastiera | Da tastiera sola: check-in e peso, spunta della spesa con annulla, aggiunta di un pasto al piano; i fogli (`<dialog>` modale) tengono il focus dentro, chiudono con Esc e restituiscono il focus a chi li ha aperti | `a11y-keyboard.spec.ts` (+ `packages/ui/src/components/sheets.test.tsx`) |
| Annunci | Snackbar: `role=status` (errori `role=alert`); verificato che l'esito del check-in sia in una regione live | `Snackbar.tsx`, `a11y-keyboard.spec.ts` |
| Bersagli | 44 px minimi, nelle specifiche di schermata esistenti (`smallTargets`) | e2e per schermata |

## Corretto in questo audit
- Testo grezzo tecnico mostrato all'utente (codici come `stale`, `invalid-record`, messaggi di eccezione IndexedDB, messaggi inglesi di Open Food Facts nell'interfaccia italiana, titolo di errore della bilancia): ora frasi nella lingua scelta, che dicono cosa è rimasto com'era e cosa fare.
- Testo al 200 %: barra in alto, intestazione di pagina, intestazioni di sezione e pulsanti con etichetta lunga andavano a capo spingendo la pagina di lato; ora vanno a capo (`flex-wrap`, colonna `minmax(0,1fr)`, pulsanti con etichetta che va a capo).
- Nuovo `prefers-contrast: more`.
- SNW-2802, testo al 200 % su tutte le rotte: l'azione di `PageHeader` e la navigazione del calendario vanno a capo; `DayStrip` (check-in, benessere) si ripiega su due righe invece di uscire dallo schermo; le griglie a due colonne di Foods, Metric, Oggi e Alimentazione diventano una colonna quando la colonna scende sotto una larghezza minima in `rem`; la barra in basso non sovrappone più le destinazioni (etichette che vanno a capo); ogni figlio diretto del contenuto può restringersi (`min-inline-size: 0`). L'elenco `KNOWN_WIDE_AT_200` è eliminato: nessuna rotta è più esentata.

## Verificato a mano
Guardate le schermate a 390 px con testo al 200 % dopo le correzioni (barra in alto su due righe, titolo e azione su righe separate). Nessuna regressione a 100 %.

## NON verificato (da collaudare)
- **Screen reader reali**: TalkBack (Pixel 9a) e VoiceOver (iPad Air 4). Ordine di lettura, annunci delle regioni live, nomi dei pulsanti-icona con la voce vera.
- Zoom del browser al 200 % (non solo del testo) e dimensione del testo di sistema su Android/iOS.
- Alto contrasto del sistema operativo (`forced-colors`) su Windows.
- Esperienza con switch/controllo vocale.

## Residui in backlog
SNW-2800 (shortcut PWA solo in italiano), SNW-2801 (testi tecnici rivisti ma ancora grezzi: import, script allenamento, problemi dispensa), SNW-3800 (fatto: 320 px e testo al 200 % insieme, tutte le rotte, test a11y-text-200); SNW-5200 (fatto: a 320 px + 200 % la barra in alto resta una riga, la navigazione in basso scorre di lato con nomi interi, i segmentati vanno a capo; misurato da `shell-320.spec.ts`, che include gli elementi fissi; residui SNW-5900/5901), SNW-2803 (formati data/numero/unità: verifica per lingua nei test di schermata).
SNW-5700 (ex SNW-2800: shortcut PWA solo in italiano, limite del manifest), SNW-5701 (ex SNW-2801: restano problemi dispensa e righe dello script, per scelta), SNW-3800 (320 px e testo al 200 % insieme: ~15 rotte scorrono ancora di lato; più severo di WCAG 1.4.4 e 1.4.10 singoli). Fatti: SNW-2801 (dettaglio tecnico in sezione ripiegata «Dettaglio per l'assistenza»), SNW-2803 (`formats-by-language.spec.ts`: date, numeri, euro e unità in it/en; correzione di `en` → en-GB in `i18n/intl.ts`).
