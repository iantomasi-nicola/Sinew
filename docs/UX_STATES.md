# Stati e movimento (SNW-4800)

Inventario di come le schermate e i componenti condivisi mostrano **caricamento, vuoto, errore, parziale, offline, salvataggio, quarantena**, con ciò che manca o è incoerente. Aggiornato 2026-12-25 (ramo `ai/ux/motion-states`). Stato: ✔ uniforme · ◐ presente ma incoerente · ✘ mancante.

## 1. Componenti condivisi (`packages/ui`)

| Componente | Stato che copre | Note |
|---|---|---|
| `Skeleton` | caricamento | Altezza predefinita ora **12rem** (prima 1rem: ~16 schermate intere partivano da una riga e saltavano all'arrivo dei dati). Una riga di testo passa `height="1rem"`. Fermo con `prefers-reduced-motion`. |
| `EmptyState` | vuoto | Titolo + una sola `action` (convenzione, non imposta dal tipo). |
| `ErrorState` | errore | `role="alert"`, segno «!» oltre al colore, `action` opzionale. |
| `Snackbar` | salvato / fallito / annulla | Capsula fissa, non sposta il contenuto; l'errore ha ora il segno «!» (non solo colore); `action` = Annulla. |
| `Sheet` | rotta-foglio | Entra con `rise` (token `--motion-base`/`--easing-emphasized`), come Snackbar. |
| `ConfirmAction`, `ProposalReview`, `GapList`, `Callout` | conferma / parziale / lacune | Parziale = `GapList` + `Callout`, già usati da Progress, Energia, Report. |
| `Ring` | caricamento | Usa `Skeleton circle`. |

## 2. Schermate (per area)

| Area | Caricamento | Errore | Vuoto | Salvataggio | Note / mancanti |
|---|---|---|---|---|---|
| Oggi (`today/*`) | ✔ Skeleton per blocco | ✔ | ✔ | ✔ Snackbar (pasti) | — |
| Pasti, Piano, Cibi, Ricette | ✔ | ✔ | ✔ | ✔ Snackbar + annulla | fogli del piano senza stato di errore proprio (errori via Snackbar) |
| Dispensa, Spesa, Modo negozio | ✔ | ✔ | ✔ | ✔ Snackbar + annulla | — |
| Check-in, Progressi, Energia, Report | ✔ | ✔ | ◐ Energia/Check-in senza `EmptyState` (testo nel corpo) | ✔ Snackbar (Check-in) | **SNW-4803** |
| Allenamento (settimana, log, record, esercizi, editor) | ✔ | ✔ | ✔ | ✔ | — |
| Calendario | ✔ | ✔ | ✔ | ✔ | — |
| Bilancia / Composizione | ✔ | ✔ | — | ✘ (conferma nella misura stessa) | — |
| intervals.icu | ✔ | ✔ | ✔ | — | offline: messaggio per schermata, non uniforme (**SNW-4804**) |
| Importa / Ripristina / Quarantena | ◐ `Preview` senza `ErrorState` | ◐ | ✔ | ✔ rapporto | quarantena ha schermata dedicata ✔ |
| Nutrizione (micro, ottimizzatore, prezzi, spesa, evidenze, rifornimento) | ✔ | ◐ `Fueling` ed `Evidence` senza `ErrorState` | ✔ | — | **SNW-4805** |
| Allenamento live (`workout/Choose`) | ✔ | ✘ | ✔ | — | **SNW-4805** |
| Impostazioni, Account, Stile | ✔ (statici) | ✔ | — | ✔ | — |
| Rotta fallita (`RouteError`) | — | ✔ dentro la shell | — | — | — |
| Offline (shell) | — | — | — | — | PWA: i dati sono locali, la schermata si apre; un solo avviso di sync (`SyncIndicator`) ✔ |

## 3. Incoerenze trovate e cosa è stato fatto

1. **Skeleton alto 1 rem** su ~16 schermate intere → spostamento di layout all'arrivo dei dati. *Corretto* (default 12rem) + misura CLS permanente (§5).
2. **Pulse infinito** dello skeleton e dello spinner di aggiornamento non si fermavano con `prefers-reduced-motion` (la durata a 0 ms lasciava comunque l'animazione "viva"). *Corretto* (`animation: none`) + test.
3. **Errore del Snackbar solo a colore.** *Corretto*: segno «!».
4. **`loading.failedBody` dice «ricarica la pagina»** senza un pulsante: il rimedio è testo, non azione (**SNW-4801**: `ErrorState` con azione «Riprova»; non fatto qui perché tocca ~40 file dei rami v1x/ux-flows).
5. **Transizione di rotta**: nessuna dissolvenza; la shell tiene la schermata precedente durante il download (`startTransition`) e poi la sostituisce di colpo. Scelta voluta (nessun salto, nessuna animazione da misurare); una dissolvenza di sola opacità è in backlog (**SNW-4802**).
6. **Oggi con dati: CLS 0,345** (misurato dal nuovo test): il promemoria backup arrivava sopra i pasti dopo la lettura dell'ultimo cambiamento, e il segnaposto dei pasti (14rem) era metà del contenuto. *Corretto*: promemoria dopo il contenuto, segnaposto 20rem; ora < 0,1 su 12 rotte × 3 larghezze.
7. **Due `@keyframes rise`** (Sheet, Snackbar) con spostamenti diversi ma entrambi da token di spazio e durata: coerenti, non unificati (scelta: lo sheet viaggia di più perché è più grande).

## 4. Movimento

- Fonte unica: `packages/tokens` (`--motion-fast|base|slow`, `--easing-standard|emphasized`). Con `prefers-reduced-motion: reduce` le tre durate diventano `0ms`.
- Animazioni infinite ammesse solo come indicatori di lavoro in corso: Skeleton, spinner di aggiornamento, impulso della bilancia, barra della scansione. Tutte con override `animation: none`.
- Nessuna durata o easing letterale nei CSS Modules.

## 5. Test permanenti

- `apps/web/src/styles/motion.test.ts` (unit): ogni `animation`/`transition` usa `var(--motion-*)` e nessuna curva/durata letterale; le animazioni infinite sono in una lista chiusa e hanno l'override per reduced motion; il file dei token azzera le durate.
- `tools/e2e/tests/motion-states.spec.ts` (e2e): CLS < 0,1 sulle rotte principali (vuote e con dati, telefono/tablet/desktop); con `emulateMedia({ reducedMotion: "reduce" })` nessuna durata calcolata > ~0 e nessuna animazione infinita in corso.

## 6. Backlog

| ID | Cosa | Milestone |
|---|---|---|
| SNW-4801 | **Fatto (ai/ux/polish-3)**: `ErrorState retry` + `RetryProvider` (`@sinew/ui/retry`, fornito dalla shell: «Riprova» rimonta la schermata e rilegge) su 42 schermate di lettura. Mancano Misure e Promemoria (SNW-5300) | V1 Beta |
| SNW-4802 | Dissolvenza di sola opacità tra rotte (da token, senza CLS) | V1 Beta |
| SNW-4803 | `EmptyState` con azione unica in Energia e Check-in | V1 Beta |
| SNW-4804 | Messaggio offline uniforme per le schermate che dipendono dalla rete (intervals.icu, OFF, meteo) | V1 Beta |
| SNW-4805 | **Fatto**: Fueling, Evidence, Workout Choose (con Riprova) e Import Preview (senza: SNW-5304) | V1 Beta |
