# UI_PLAYBOOK — come si costruisce una schermata di Sinew (per ogni AI)

Scopo: chiunque (principale, secondaria, sub-agente) costruisca una schermata produce lo **stesso risultato** per codice, UI e UX. Regole generali in `CLAUDE.md`; identità e token in `docs/DESIGN_SYSTEM.md`. Questo file dice **come**. Esempi viventi: `apps/web/src/features/{pantry,shopping,checkin,progress,foods}`.

## 1. Dove sta il codice
- Una cartella per area: `apps/web/src/features/<area>/` con le schermate (`<Nome>.tsx` + `<Nome>.module.css`), i test, un catalogo testi `messages.ts` (it+en) e, se serve, `read.ts`/`actions.ts` (lettura e scrittura dei record) e un modello PURO (`<area>.ts`) senza React.
- Una sola riga di rotta lazy in `apps/web/src/routes.tsx` (o una voce `...<area>Routes` se l'area ha più percorsi); gli URL sono stabili. Ogni schermata e ogni foglio è una rotta.
- Destinazioni di navigazione: mappa unica `apps/web/src/shell/destinations.ts` (telefono: capsula in basso; tablet/desktop: rail/sidebar). Non aggiungere voci a mano altrove. **Un nome per cosa, ovunque** (menu, titolo, schede, Cerca, scorciatoie, Oggi): «Allenati»/«Train now» = sessione dal vivo (`/workout`), «Programma»/«Program» = settimana, registro, massimali e gara (`/training`); ogni schermata ha un sottotitolo di una riga che dice cosa contiene.
- **Mai** modificare `packages/domain|data|sync|science` da una schermata: se serve un cambio o trovi un bug, scrivi un test che lo riproduce, descrivilo in `docs/AGENT_HANDOFF.md` («Richieste tra sessioni») e aggira nel modo più semplice dentro `features/<area>`.

## 2. Dati
- Leggi con `useCollection(runtime, "<collezione>")` (`apps/web/src/data/useCollection.ts`) dentro `WithRuntime` (`src/data/Ready.tsx`): si aggiorna dopo ogni scrittura locale e ogni sync.
- Converti i record in valori di dominio solo con i ponti di `@sinew/data` (`foodFromData`, `weighInFromData`, …): le righe illeggibili vanno **da parte con avviso**, mai pagina bianca. Scrivi con `putRecord`/`removeRecord` (eliminare = tombstone, sempre con «Annulla»).
- Tre cose diverse: scorta reale (movimenti), consumo pianificato (piano), consumo effettivo (log). `null ≠ 0`: sconosciuto si mostra «?»/«n.d.», mai 0. Ogni grandezza fisiologica ha la sua provenienza (`ProvenanceBadge`: misurato/derivato/stimato).
- Quello che si calcola (liste, totali, trend) è **derivato** da funzioni pure del dominio, non uno stato salvato in più.
- Bozze di moduli: persisti in `localStorage` per rotta (letta con Zod, in try/catch), ripristina con banner e «Scarta le modifiche».

## 3. Testi e bundle
- Testi in un catalogo proprio `features/<area>/messages.ts` con `useCatalog` (vedi `src/i18n/catalog.ts`): **non** aggiungere chiavi a `i18n/messages.ts` (è nel bundle iniziale). Italiano + inglese, parità testata.
- **Budget**: JS iniziale ≤110 KB gzip (`pnpm --filter @sinew/web budget`), CSS ≤10 KB. Tutto ciò che non serve al primo paint è lazy (rotte, librerie pesanti, cataloghi). Mai alzare il limite.

## 4. UI e UX
- Componenti e pattern da `@sinew/ui` (intestazione di pagina, sezione, lista a slot fissi, barra azioni con gerarchia dei bottoni, controllo segmentato, metriche, stati vuoto/errore/caricamento, snackbar): **non** inventare bottoni o righe nuovi in una schermata. Se manca un pattern, proponilo (si aggiunge a `packages/ui` con test e alla guida di stile `/style`), non lo si copia nella schermata.
- CSS Modules + custom properties + `@layer`; vietati `!important`, colori/px fuori dai token, stili inline salvo variabili dinamiche. Solo tema scuro (3 palette, mai blu, mai rosa), vetro sobrio per barre/intestazioni/fogli, card tonali leggibili.
- Un pulsante accanto a un campo (Scansiona, Cerca, Applica) va nello slot `action` di `Field`: sta alla fine dell'input, sulla sua stessa linea e alla stessa altezza, mai a livello dell'etichetta; se è troppo lungo per lasciare 10 rem all'input scende sotto. Mai righe flex o margini calcolati a mano per allinearlo.
- Una sola azione primaria per vista, sempre nello stesso punto; azioni distruttive separate e sempre annullabili; precompila e conferma a un tocco (principio «aprirla meno»); sezioni ripiegabili chiuse di default, ma **non** nei moduli che si usano di continuo (editor alimento: tutto in vista, compatto); un numero compare una sola volta per schermata; bersagli ≥44 px; focus visibile; tastiera completa; `prefers-reduced-motion` e `prefers-reduced-transparency` rispettati.
- Layout per dispositivo (non mobile ingrandito): telefono 390 (capsula in basso, azioni raggiungibili col pollice), tablet 820 (rail), desktop 1440 (sidebar compattabile, colonna principale + pannello laterale `Split`).

## 5. Test e verifica (prima di dire «fatto»)
1. Unit/integrazione con `createTestRuntime` (`src/test-support/runtime.ts`): valori attesi calcolati **a mano** nel test (non richiamando la stessa funzione che si prova), stati vuoto/errore, righe illeggibili, annulla ripetuto.
2. E2E Playwright in `tools/e2e/tests/<area>.spec.ts` a 390/820/1440: crea → ricarica → persiste → **offline** funziona; axe (contrasto incluso), bersagli ≥44 px, nessuno scroll orizzontale, nessun errore in console. Usa una porta tua: `E2E_PORT=43xx pnpm --filter @sinew/e2e test` (mai la 4180 condivisa; mai `pkill -f`, salva il PID dei server).
3. **Guarda davvero gli screenshot** (390/820/1440, 3 palette) e correggi: allineamenti, ritmo, gerarchia, overflow. Per ogni schermata nuova o cambio sostanziale **mostra gli screenshot all'utente**.
4. `pnpm install`, `pnpm lint`, `pnpm -r --workspace-concurrency=1 typecheck`, test di `apps/web` e dei pacchetti toccati, build + budget, e2e completo 3 volte stabile. Un test che passa a volte si indaga (finora la causa era sempre reale: orologio, porta, attese troppo corte).

## 6. Processo
- Prenota in `docs/claims/` prima di lavorare (`scripts/claims.sh --fetch`); commit piccoli e frequenti (un limite d'uso può fermarti: `wip:` va bene); Conventional Commits in inglese.
- Sub-agenti: percentuale ogni 5% al coordinatore (`CLAUDE.md`); la principale rilegge il diff, rilancia i controlli e integra con `git merge`/`cherry-pick` (mai `pull --rebase` con merge commit).
- Dubbi: domande all'utente in un blocco di codice da compilare, solo se servono davvero a lui.
- Backlog: ogni gap va in `docs/LEGACY_MAP.csv` (ID nuovo, mai riusato: controlla i duplicati).
