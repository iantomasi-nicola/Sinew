# ADR 0004 — Governo delle formule scientifiche

**Stato:** Accettata (27/10/2026)

## Contesto
Nel vecchio Engine ogni formula richiedeva l'approvazione dell'utente una per una. L'utente (27/10) ha delegato la scelta all'AI, purché basata su gold standard indicizzati su PubMed o accreditati, e ha chiesto di rivalutare da zero anche le formule già usate.

## Decisione
Processo in `docs/SCIENTIFIC_METHODS.md`: scelta del modello più semplice con evidenza migliore, documentazione completa (equazione, coefficienti, unità, DOI/PMID, popolazione, errore, limiti, alternative) con stato di verifica; test numerico indipendente; versione e data di attivazione; interruttore. A ogni release: elenco dei numeri dell'utente che cambiano, con prima e dopo. Evidenza debole o contestata: dichiarata, non risolta in silenzio.

## Conseguenze
Nessuna formula entra senza almeno l'abstract letto. La lettura del testo primario è l'eccezione e va dichiarata.
