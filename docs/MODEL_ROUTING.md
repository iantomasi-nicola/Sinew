# MODEL_ROUTING — selezione intelligente del modello AI

Regola permanente (utente, 27/10/2026). Vale per **ogni** sessione, AI e agente che collabora al progetto, sub-agenti inclusi.

## Obiettivo
Usare il **modello meno costoso capace di svolgere correttamente il lavoro**: equilibrio tra qualità, affidabilità, velocità e consumo delle quote giornaliere/settimanali.

## Tabella di scelta
| Modello — effort | Quando |
|---|---|
| Haiku — Low | Documentazione semplice, riassunti, operazioni ripetitive |
| Sonnet — Low/Medium | Sviluppo ordinario, UI, bug, test |
| Sonnet — High | Integrazioni e modifiche complesse |
| Opus — Medium/High | Architettura, ricerca scientifica difficile, algoritmi critici, problemi sistemici |

**Tetto assoluto: High.** Max, Extra High o equivalenti sono **vietati**, anche se il lavoro sembra richiederli: si spezza il task o si registra il limite nel backlog.

## Procedura prima di ogni task significativo
1. Valutare complessità e rischio del task e confrontarli con la tabella.
2. Se modello ed effort in uso sono già quelli più convenienti: procedere, senza commento.
3. Altrimenti **fermarsi prima di iniziare** e scrivere all'utente, in questo formato:

   > Bro, imposta questo ora: **[MODELLO] — effort [LIVELLO]**.

   seguito da una spiegazione breve del perché è la scelta migliore e da come cambiare configurazione (selettore del modello dell'app, oppure `/model` e `/effort` nel terminale).
4. **Attendere che l'utente risponda «fatto»** prima di procedere. Se disponibile, verificare il modello effettivo (`get_session`: `session_context.model`); l'effort non è osservabile, ci si fida della risposta.

## Quando rivalutare
Solo quando la complessità cambia in modo significativo (es. da documentazione a ricerca scientifica, da UI ad algoritmo di sincronizzazione). **Non** interrompere l'utente per ogni piccola operazione: modifiche di un file di documentazione, un test, un refactor locale non richiedono una nuova valutazione. Si può **scendere** di modello senza chiedere solo per ciò che è mero lavoro di routine delegato a un sub-agente (vedi sotto).

## Sub-agenti e sessioni figlie
Chi lancia un sub-agente o una sessione figlia sceglie il modello secondo questa tabella (parametro `model`) e non supera mai High. Un sub-agente non può chiedere all'utente di cambiare configurazione: se il task richiede di più, lo dice al chiamante, che segue la procedura sopra.

## Indicazioni per le milestone di `docs/ROADMAP.md`
Orientative: si rivalutano sul lavoro reale, non sono vincolanti.

| Milestone | Modello — effort |
|---|---|
| Documentazione, backlog, handoff, Release Report | Haiku Low (Sonnet Low se serve coerenza con molti file) |
| R-SCI Revisione scientifica | Opus High |
| R1 Spike sync (simulatore, property test, confronto) | Opus High |
| R0 Foundation | Sonnet Medium |
| R2 Dominio (unità, soldi, ledger, provenienza) | Opus Medium |
| R3 Dati locali e backup | Sonnet Medium |
| R4 Supabase, RLS, sync engine | Opus High per il protocollo, poi Sonnet High |
| R5 Design system e shell | Sonnet Medium |
| R6 Foods & Recipes | Sonnet Medium |
| R7 Pantry & Shopping (ledger) | Sonnet High |
| R8 Meal Plan | Sonnet Medium/High |
| R9 Check-in & Energy | Opus Medium (formule dal registro R-SCI) |
| R10 S400 (BLE, equazione) | Opus Medium |
| R11 Workout Live (macchina a stati) | Sonnet High |
| R12 Migrazione | Sonnet High |
| R13 Hardening | Sonnet High |
| R14–R16 Training, planner, report | Sonnet Medium/High |
| Bug, test, UI ordinaria | Sonnet Low/Medium |
