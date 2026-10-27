# ROADMAP — Sinew

Stato a 27/10/2026: **R1 iniziata con un modello locale del cursore; nessuna milestone completata**. Lo stato dichiarato nel vecchio Engine è solo evidenza. Taglie: S ≤ ½ g · M ≈ 1–2 g · L ≈ 3–5 g · XL > 1 sett. (lavoro agente + revisione; non sono date). Una release per milestone (staging libero, produzione con conferma). Eventi che condizionano i tempi: **Sottozero** (fine novembre 2026), **Stramilano** (marzo 2027).

Ogni milestone ha uno stato: `Da fare` · `In corso` · `In verifica` · `Su staging (in attesa di collaudo)` · `Pubblicata` · `Approvata`.

## Versioni

Rispetto alla tabella del prompt iniziale: aggiunta una fase **V0 Foundation** (non visibile all'utente ma obbligatoria per la qualità) e spostati Batteria/Journal verso Insights/Lifestyle.

| Versione | Obiettivo |
|---|---|
| **V0 — Foundation** | Repo, monorepo, CI, design token, shell PWA, dati+sync, auth, migrazione di prova |
| **V1.0 — Athlete Essentials** | Come `docs/PRODUCT_SPEC.md` §2 |
| V1.1 — Nutrition Intelligence | Prezzi osservati/Open Prices, spese, micronutrienti, fueling, ricetta da link, notifiche, integratori, ottimizzatore |
| V1.2 — Training | Schede, progressioni, esercizi, storico, record/PB, story allenamento |
| V1.3 — Connected Athlete | intervals.icu avanzato (scritture, stream), meteo, dispositivi, fattori per dispositivo |
| V1.4 — Insights | Grafici/dashboard avanzate, score validati, Level |
| V1.5 — Lifestyle | Journal, DOMS, benessere |
| V2.0 — Advanced Athlete | Moduli gara (Endurance Cup), funzioni professionali giustificate dall'uso |

### Milestone di V0 + V1.0 (dipendenze, taglia, criteri di accettazione)
Taglie: S ≤ ½ g · M ≈ 1–2 g · L ≈ 3–5 g · XL > 1 sett. (di lavoro agente+revisione; **non sono date**: la qualità prevale sul calendario).

| # | Milestone | Dip. | Taglia | Accettazione |
|---|---|---|---|---|
| R0 | Foundation: monorepo, CI, lint dei confini, PWA vuota che si installa, deploy di anteprima, docs scheletro | — | M | CI verde; anteprima Cloudflare; Lighthouse PWA ok; budget attivi |
| R1 | **Spike sync** (confronto `docs/ARCHITECTURE.md` §2.3) + decisione scritta (ADR) | Toolchain locale di R0; modello iniziale indipendente dal cloud | S | Simulatore di convergenza verde con l'opzione scelta |
| R2 | Dominio: unità/soldi/ledger/provenienza + property test | R0 | L | Invarianti dimostrate; zero dipendenze |
| R3 | Dati locali + schemi + backup/ripristino/esporta | R2 | M | Round-trip identico; ripristino malformato = quarantena, mai pagina bianca |
| R4 | Supabase: schema, RLS, `push_records`, auth, sync engine | R1,R3 | XL | Convergenza multi-client; RLS due utenti; primo accesso sicuro |
| R5 | Design system v1 + shell + navigazione a URL | R0 | XL | Token testati; 3 layout; Indietro corretto per costruzione; **reazione dell'utente allo style guide su staging prima delle schermate di dominio** |
| R6 | Foods & Recipes (+ OFF, barcode, AI etichetta/stima/prezzo) | R3,R5 | XL | Flussi di creazione senza perdere la bozza; prezzo AI con provenienza |
| R7 | Pantry & Shopping (motore a ledger) | R2,R6 | L | Scenario 7 giorni verde, anche offline e sync |
| R8 | Meal Plan (giorno + settimana desktop) | R6,R7 | XL | Drag/tastiera/undo; budget INP; costi |
| R9 | Check-in & Energy + intervals.icu minimo | R3,R5 | XL | Test numerici indipendenti; niente doppio conteggio; "come è calcolato" |
| R10 | S400: BLE + dati grezzi + equazione sperimentale + condivisione | R9 | L | Vettori di test da ricostruire (vecchio `BIA_PROPOSAL.md` §5, da rileggere); formula scelta in R-SCI con fonti |
| R11 | Workout Live | R5 | XL | Macchina a stati; salvataggio/terminazione testati; volumi separati |
| R12 | Migrazione dal vecchio Engine | R3,R6–R9 | L | Dry-run con parità; idempotenza |
| R-SCI | **Revisione scientifica** (BMR/TEF/NEAT/EAT/TDEE/calibrazione, composizione corporea, zone, previsione gara, 1RM): `SCIENTIFIC_METHODS.md` con fonti e stato di verifica | — (può partire subito, in parallelo a R0) | L | Ogni formula con PMID/DOI, test numerico a due vie, stato di verifica dichiarato |
| R14 | Training core 1: record e massimali, zone di corsa, goal | R3, R5, R-SCI | M | Test numerici delle zone/1RM; goal con storico |
| R15 | Planner allenamenti + script intervals (parser, editor, anteprima grafica per sport); intervals.icu in lettura | R5, R9 | XL | Sposta/cambia workout con undo; parser con test di proprietà; **decisione D13** su scrittura verso intervals.icu |
| R16 | Report, abitudini, progressi del fisico, costi alimenti | R6–R9, R14 | L | Numeri dei report = numeri del dominio; costi coerenti col piano |
| R13 | Hardening: perf, a11y, sicurezza, PWA, matrice dispositivi | tutte | L | Budget rispettati; `/security-review`; V1.0 RC |

Percorso critico: R0 → R1 → R4. R5 può correre in parallelo a R2–R4 (owner diversi).

## Rischi e criticità

| # | Rischio | Mitigazione |
|---|---|---|
| 1 | **Sync** sbagliata → perdita dati | Spike + simulatore + property test prima del codice; punto di ripristino locale sempre |
| 2 | **BIA senza riferimento**: senza DXA non si può dire se la stima è giusta | Confidenza "bassa" dichiarata; mostrare fonti affiancate; raccogliere dati grezzi ≥14 giorni; taratura quando avrai un riferimento. **Non** prometto precisione |
| 3 | Web Bluetooth solo su Chromium/Android | Interfaccia `ScaleSource`; fallback manuale e Vitals→intervals.icu; test su Pixel |
| 4 | iPad: eviction dei dati, push limitato | `persist()`, indicatore cloud, installazione guidata |
| 5 | Scope creep ("quasi tutte le funzioni") | Inventario con gate: ogni funzione entra solo dal backlog con ID |
| 6 | Coordinazione tra IA | CODEOWNERS, contratti, PR in bozza come claim |
| 7 | Limiti dei piani gratuiti (Supabase mette in pausa i progetti inattivi; Cloudflare/AI) | Verificare i limiti attuali in console; `dev` può dormire; AI sulle chiavi dell'utente |
| 8 | Stime AI scambiate per dati veri (prezzi, nutrienti) | `ProvenanceBadge`, conferma obbligatoria, Open Prices come verifica |
| 9 | Fonti scientifiche non lette sul testo primario | Stato per formula; solo "verificate/secondarie" in V1 |
| 10 | Migrazione di dati sporchi | Quarantena, dry-run, parità |
| 11 | Nome/marchio | Verifica formale EUIPO TMview/USPTO prima di registrare dominio/store |
| 12 | Giudizio visivo soggettivo | Style guide presentato all'utente su staging *prima* delle schermate di dominio; design review a ogni PR UI |
| 13 | Dipendenza da Open Food Facts/Prices (disponibilità, ODbL) | Cache, attribuzione, degradazione elegante |

## Stato corrente
| Milestone | Stato |
|---|---|
| R0 Foundation | In corso: workspace pnpm, runner, definizione CI e confini del dominio verificati dal lint. Shell PWA, browser test, budget e deploy ancora da fare; collaudo cloud dipendente dai relativi account |
| R-SCI Revisione scientifica | Da fare — può partire subito, senza codice |
| R1 Spike sync | In corso — controesempio del cursore e trasporto deterministico in `spikes/sync/`; clock skew, recovery, confronto adapter e scelta ancora da fare |
| R2 Dominio | In corso — quantità e conversioni esplicite implementate; denaro, ledger e provenienza ancora da fare |
| R3–R16 (salvo voci sopra) | Da fare |
