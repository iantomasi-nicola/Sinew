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

## Principi aggiuntivi (dalla versione parallela del ramo `ai/docs/model-routing-policy`, assorbita qui)
- Prima di scegliere considera: rischio, complessità, importanza delle decisioni, ampiezza del contesto, possibilità di test automatici e **disponibilità effettivamente verificata** dei modelli nell'ambiente in uso. Non assumere che esistano versioni, accessi o prezzi specifici senza verifica.
- Scegli il modello meno costoso **e** l'effort più basso che garantiscano qualità adeguata; preferisci i test automatici locali a token spesi su controlli ripetibili.
- Evita cambi superflui: se il modello corrente è sufficiente e il vantaggio del cambio è marginale, continua.
- Se il modello consigliato non è disponibile o l'utente non vuole cambiarlo, proponi il migliore disponibile con effort ≤ High oppure scindi il compito e dichiara il compromesso: non bloccare il progetto.
- Se High non basta, **non alzare la soglia**: riduci il problema, usa fonti/test/tool, delega un sotto-compito pertinente o chiedi una decisione all'utente.
- Ogni AI verifica da sé il proprio modello: non presume di condividere modello, quota o contesto con altre sessioni.
- Niente agenti paralleli per compiti microscopici (il costo dei contesti duplicati supera il vantaggio). Trasferisci il contesto con documenti mirati (`docs/START_HERE.md`, `docs/AGENT_HANDOFF.md`), non rileggendo tutta la repo.
- Non inventare percentuali di quota, token o risparmi garantiti.

## Quando rivalutare
Solo quando la complessità cambia in modo significativo (es. da documentazione a ricerca scientifica, da UI ad algoritmo di sincronizzazione). **Non** interrompere l'utente per ogni piccola operazione: modifiche di un file di documentazione, un test, un refactor locale non richiedono una nuova valutazione. Si può **scendere** di modello senza chiedere solo per ciò che è mero lavoro di routine delegato a un sub-agente (vedi sotto).

## Modello predefinito e delega (regola dell'utente, 27/10/2026)
L'utente imposta **una sola volta** il modello predefinito: **Sonnet — effort Medium**. Da quel momento **non si cambia modello a mano**: la sessione principale è l'**orchestratore** e sceglie il modello giusto per ogni compito, delegandolo a un sub-agente con il parametro `model` (e `effort`, con il tetto High).
- **Delegare a Opus (Medium/High)**: architettura, protocolli, algoritmi critici (sync, ledger, formule), ricerca scientifica difficile, problemi sistemici.
- **Delegare a Sonnet (High)**: integrazioni e modifiche complesse ben specificate, implementazione di formule o schemi già documentati.
- **Delegare a Haiku (Low)**: documentazione semplice, riassunti, operazioni ripetitive.
- **Farlo l'orchestratore (Sonnet Medium)**: sviluppo ordinario, UI, bug, test, integrazione dei risultati, comunicazione con l'utente.
- **La procedura «Bro, imposta questo ora» resta solo come ultima risorsa**: quando un compito difficile richiede un dialogo continuo con l'utente e non si può delegare.
- Il tetto resta **High**: mai Max, Extra High o equivalenti, anche nei sub-agenti.

### Regole per delegare
1. Compiti con **pacchetti o cartelle disgiunti**: due agenti non toccano gli stessi file; il lavoro dell'orchestratore sta in un'area diversa.
2. Ogni sub-agente lavora in una **copia isolata** (worktree), fa commit piccoli e **non fa push né PR**: il ramo assegnato lo aggiorna solo l'orchestratore, che integra, rigenera il lockfile, esegue tutti i controlli e pusha.
3. Il prompt è **autosufficiente**: file da leggere, confini, versioni esatte (≥ 14 giorni), criteri di verifica, formato del commit, **report finale in italiano**.
4. L'orchestratore **non si fida del report**: rilegge il diff, rilancia lint, typecheck e test prima di integrare, e dichiara all'utente cosa è stato delegato e a chi.
5. Un sub-agente non può chiedere nulla all'utente: se serve una decisione, la segnala nel report.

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
