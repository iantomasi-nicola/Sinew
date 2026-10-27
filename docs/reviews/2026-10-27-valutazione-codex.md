# Valutazione del lavoro di Codex («astra», effort high) — 27/10/2026

**Voto complessivo: 68/100.** Giudizio basato su cosa ho verificato, non su impressioni.

## Cosa è stato valutato
Due rami di Codex, entrambi partiti dalla `main` ferma (`8ff2c02`), 8 commit in tutto (autore git: Nicola Iantomasi):
- `ai/codex/r1-sync-cursor-review` (5 commit): documento di revisione, modello del cursore di sync con controesempio, trasporto di rete deterministico, scaffold del workspace, modulo `Quantity`, ADR 0007.
- `ai/docs/model-routing-policy` (3 commit): politica di scelta di modello ed effort.

## Cosa ho verificato davvero
- Ho fatto il checkout del ramo e ho eseguito `pnpm install --frozen-lockfile` e `pnpm check`: **lint, typecheck e 68 test passano** (4 file di test).
- Ho letto `quantity.ts`, i test del cursore, il trasporto di rete, `TECHNICAL_REVIEW.md`, ADR 0007 e `SONNET_HANDOFF.md`.
- Ho confrontato i rami con il ramo di integrazione `claude/sinew-engine2-setup-0xhk4t` (stessi controlli verdi: lint, typecheck, ≈300 test) e ho provato un merge a secco: **14 file in conflitto**. Ho applicato `scripts/guard-paths.sh` ai suoi diff.
- **Non ho** letto riga per riga tutti i test e **non** ho potuto leggere l'esito della CI remota (il proxy blocca l'API GitHub, lo dichiara anche Codex). Non so quale modello e quale effort siano stati usati davvero.

## Punteggi per criterio
| Criterio | Peso | Voto | Motivo |
|---|---|---|---|
| Qualità tecnica del codice consegnato | 30% | 86 | `Quantity` ben progettata (tipo nominale, `Result` invece di eccezioni, conversioni tra dimensioni solo se dichiarate, errori espliciti, 600 casi generati con fast-check); lint e typecheck puliti; ADR chiaro con limiti dichiarati |
| Qualità dell'analisi e della revisione | 20% | 80 | Il rischio principale (cursore `server_seq` con sovrapposizione fissa che perde una riga a commit tardivo) è reale e **confermato in modo indipendente** dallo spike dell'altro ramo; giusti anche l'HLC che non esprime l'intento, il primo collegamento senza stati eseguibili e le incoerenze della roadmap |
| Onestà e calibrazione | 10% | 90 | Dichiara limiti, «non è un benchmark», CI non verificabile, nessuna formula scientifica adottata |
| Coordinamento e integrazione | 25% | 35 | Ha lavorato su una `main` vecchia mentre il ramo di integrazione era 20+ commit avanti da oltre un'ora (visibile con `git ls-remote`): ha rifatto scaffold del monorepo, configurazione lint, CI, simulatore di rete e politica dei modelli già esistenti. 14 conflitti al merge; 9 percorsi riservati toccati (le regole `AI_BOUNDARIES` stavano però solo sull'altro ramo, quindi non poteva vederle) |
| Valore netto per il progetto | 15% | 55 | Nuovo e utile: modulo `Quantity` (parte di R2, in ritardo sull'altro ramo), controesempio del cursore, elenco dei rischi. Duplicato: il resto |

Media pesata: 0,30·86 + 0,20·80 + 0,10·90 + 0,25·35 + 0,15·55 = **67,8 → 68**.

## Cosa è colpa sua e cosa no
Il difetto principale (lavoro duplicato) nasce in parte dal processo: `main` era ferma e il ramo di lavoro stava altrove, e due AI sono state avviate in parallelo senza che l'una vedesse l'altra. Resta però una mancanza: un `git fetch --all` / `git ls-remote` all'inizio avrebbe mostrato l'altro ramo, e la regola «guarda branch e commit recenti» era scritta in `CLAUDE.md`. La sua revisione dichiara di aver letto «origin/main» ma non elenca gli altri rami.

## Cosa recuperare e cosa scartare
| Contenuto | Decisione |
|---|---|
| `packages/domain/src/quantity.ts`, `result.ts`, test, ADR 0007 | **Recuperare** come primo pezzo di R2 (cherry-pick dei soli file, non del workspace) |
| `spikes/sync/cursor.test.ts` e `sequence-visibility-model.ts` | **Recuperare** come test di regressione che giustifica il lock per utente dell'ADR 0002 |
| Rischi di `TECHNICAL_REVIEW.md` ancora aperti (semantica dell'HLC, tombstone e retention, rientro di dispositivi offline da molto tempo, interruzioni del primo collegamento) | **Portare nel backlog** di R4b |
| Scaffold, eslint, CI, lockfile, `network.ts` | **Scartare** (duplicati dell'integrazione) |
| `ai/docs/model-routing-policy` | **Scartare**: duplica `docs/MODEL_ROUTING.md` già presente |

## Limite di questo giudizio
Lo scrive un'AI della famiglia Claude su un'AI concorrente: per ridurre il rischio di parzialità ho basato il voto su esecuzioni e diff verificabili, e ho dichiarato ciò che non ho potuto controllare.

## Correzioni applicate (27/10 sera)
| Problema lasciato dal lavoro di Codex | Correzione |
|---|---|
| Tre tipi `Result` diversi (dominio, dati) dopo l'integrazione di `Quantity` | Un solo `Result`, `ok` e `err` nel dominio; `@sinew/data` li importa (dipendenza `@sinew/domain`), eliminato il duplicato; `science` resta con il suo `Result` a `issues` perché ha un'altra semantica (SNW-257 chiuso per dominio e dati) |
| Controesempio del cursore non nella suite | Portato in `spikes/r1-sync` (`test/cursor-overlap.test.ts`, 8 test): prova che nessuna sovrapposizione finita basta e giustifica il lock per utente dell'ADR 0002 |
| Roadmap ancora con lo «scontrino» tra le funzioni future, già rimosso dall'utente | Tolto da V1.1 |
| Setup che citava ancora `engine2` | Aggiornato al nome `Sinew` |
| Rischi aperti sul protocollo (HLC e intento, tombstone, rientro offline, primo collegamento) | Nel backlog (SNW-258) per R4b |
| `main` ferma, causa del lavoro duplicato | Segnalato nell'handoff; avviso sulla `main` in attesa dell'ok dell'utente |
