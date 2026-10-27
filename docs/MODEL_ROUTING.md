# MODEL_ROUTING — scelta modello e effort per ogni task

**Regola permanente**, applicabile a Claude Code, a ogni sessione e a tutti gli agenti che lavorano su Sinew. Richiamata da `CLAUDE.md`.

## Obiettivo

Massimizzare la qualità utile **per unità di consumo**, preservare le quote giornaliere/settimanali e ridurre costi, token e tempo. Un modello più potente non è automaticamente la scelta migliore. Non usare mai effort superiori a **High** (vietati Max, Extra High o equivalenti).

## Decisione prima di ogni task

1. Prima di un task nuovo, o quando cambia significativamente natura o complessità, considera: rischio, complessità, importanza delle decisioni, ampiezza del contesto, necessità di tool/skill, possibilità di test automatici, modello/effort attuali e disponibilità **effettivamente verificata** dei modelli nell'ambiente in uso.
2. Seleziona **il modello meno costoso e il più basso effort che possano svolgere il task con qualità adeguata**. Preferisci eseguire i test con strumenti locali piuttosto che spendere token su controlli ripetibili.
3. Routing indicativo (non rigido):
   - **Haiku + Low**: riassunti, changelog, inventari, documentazione semplice, operazioni ripetitive a basso rischio.
   - **Sonnet + Low/Medium**: bug semplici, test, UI e implementazioni circoscritte. **Sonnet + Medium** è il default per lo sviluppo ordinario.
   - **Sonnet + High**: integrazioni articolate, migrazioni localizzate, sync, refactoring complessi con requisiti già chiari.
   - **Opus + Medium/High**: architettura, scelte ad alto impatto, scientific research critica, audit complessi, algoritmi BIA/TDEE, bug sistemici difficili.
   - Usa la versione del modello effettivamente disponibile e adatta; **non assumere l'esistenza di specifiche versioni**, accessi o prezzi senza verifica.
4. Evita cambi superflui: se il modello corrente è sufficientemente adatto e il vantaggio del cambio è marginale, continua. Non interrompere per ogni micro-attività dello stesso gruppo.
5. Se il modello/effort attuale **non è la scelta ragionevolmente più efficiente**, oppure il task richiede realmente maggiore capacità, **FERMATI PRIMA di eseguire il task**. Non avviare file edit, codice o tool per quel task finché l'utente non ha confermato il cambio o scelto di proseguire così.
6. Usa esattamente questa struttura nella chat:

   **Bro, imposta questo ora: [MODELLO] — effort [LOW | MEDIUM | HIGH].**

   **Perché:** [1–2 frasi concrete sulla natura del task e sul compromesso qualità/consumo].
   
   **Come:** `/model ...` e `/effort ...` soltanto se i comandi sono supportati dall'ambiente corrente.
   
   **Poi dimmi "fatto"** (oppure indicami se non è disponibile).

   Non limitarti a suggerirlo dentro un report e non proseguire automaticamente.
7. Se il modello consigliato non è disponibile, o l'utente non vuole cambiarlo, proponi il migliore disponibile con effort ≤ High, oppure riduci/scindi il task e dichiara il compromesso. Non bloccare il progetto all'infinito.
8. **Nessun effort > High**, neppure per ricerca scientifica, debugging o audit. Se High non basta, riduci il problema, usa fonti/test/tool, delega un sottotask pertinente oppure chiedi una decisione all'utente. Non alzare automaticamente la soglia.
9. Una volta impostata la configurazione, procedi con il task e mantienila finché è sensata; rivaluta per milestone o salto di complessità, non per ogni singolo comando.

## Collaborazione multi-AI e risparmio

- Ogni AI verifica autonomamente il proprio modello disponibile: non presume di condividere selezione modello, quota o contesto con altre sessioni.
- Il lead assegna prima i task semplici a modelli economici; riserva i modelli più potenti ai punti decisionali o a review realmente complesse.
- Non aprire agenti paralleli per compiti microscopici se il costo dei contesti duplicati supera il vantaggio.
- Trasferisci contesto con documenti mirati e `docs/AGENT_HANDOFF.md`, non rileggendo l'intera repo ogni volta.
- Preferisci test automatici, ricerca mirata, diffs piccoli, commit/push frequenti e checkpoint WIP su branch separati.
- Quando utile, annota nel handoff decisioni di routing che cambiano il workflow (non ogni cambio temporaneo di effort).
- I limiti d'uso cambiano con piano e provider: non inventare percentuali di quota, token o risparmi garantiti. Se esiste un comando di verifica della disponibilità/consumo nel client, usalo prima di avanzare affermazioni specifiche.

## Verifica della regola

Prima di una nuova milestone o task sostanziale, la sessione deve saper rispondere internamente: «Il modello attuale è il meno costoso capace di svolgerlo correttamente? L'effort è al massimo High? Se serve cambiarlo, ho fermato il lavoro e scritto *Bro, imposta questo ora*?»

Questa policy prevale sulle precedenti raccomandazioni generiche di usare sempre lo stesso modello o effort. I cambiamenti alla policy si versionano su Git tramite branch, commit e review.
