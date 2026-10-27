# ADR 0008 — Magazzino a movimenti e proiezioni pure

**Stato:** Accettata (27/10/2026). Implementata in `packages/domain` (`ledger.ts`, `projection.ts`, `calendar.ts`, `money.ts`).

## Contesto
Il vecchio Engine teneva la scorta come numero modificato a mano e ha prodotto incoerenze tra piano, dispensa e spesa. L'invariante richiesta: **scorta reale ≠ consumo pianificato ≠ consumo effettivo**, e le proiezioni non alterano mai la giacenza.

## Decisione
- **Scorta reale** = somma di **movimenti** immutabili (`purchase`, `consumption`, `correction-add`, `correction-remove`, `waste`). La giacenza non è mai un campo: è `stockLevel(movimenti, cibo, giorno)`.
- **Annullare** = movimento `reversal` che punta a un altro movimento (mai una modifica). Il reversal conta dal proprio giorno; non si annulla due volte né un reversal.
- Se si consuma più di ciò che il registro dice presente, la giacenza resta a 0 e la differenza è `unaccounted` (un acquisto mancante, **mostrato**, mai nascosto né negativo).
- **Consumo pianificato** = `PlannedConsumption`: non tocca mai il magazzino. Quando si mangia davvero nasce un movimento `consumption` e la voce di piano riceve `fulfilledBy`: da lì non prenota più.
- **Proiezioni** (`projectFood`, `shoppingNeeds`) sono funzioni pure: giorno per giorno da oggi, ogni voce prende ciò che resta, il resto è «da comprare». Invarianti verificate con property test: pianificato = coperto + da comprare; scorta dopo = scorta iniziale − coperto; mai negativa; più scorta non aumenta mai gli acquisti; ingressi congelati e registro invariato.
- Ogni cibo ha **una unità base** e, se serve, una **conversione dichiarata** (1 confezione = 6 pezzi); senza, errore esplicito.
- **Soldi:** `Money` in centesimi interi con valuta; arrotondamento a metà in su; `Price` per quantità di riferimento con provenienza (`user`, `observed`, `ai-estimate`) e data. **Una stima AI resta «stima» anche dopo la conferma**; ogni costo porta il flag `estimated` e il totale lo eredita.
- **Calendario** senza `Date` (il dominio non legge l'orologio): `IsoDate`, aritmetica sui giorni verificata con valori calcolati in modo indipendente.

## Limiti dichiarati
Numeri JavaScript (non decimali esatti): errore relativo nei limiti della precisione dei double; i test lo verificano. Scadenze, confezioni aperte e lotti non sono modellati (V1.1). Le voci di piano ripetute o i modelli di settimana vivono sopra questo livello.
