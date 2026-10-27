# Spike R1 — simulatore di sincronizzazione

Simulatore **deterministico** del protocollo di sync proposto in `docs/adr/0002-sync.md`, con property test (fast-check). È scritto **prima** del motore, come richiede l'ADR.

## Cosa modella
- **Client** (`src/client.ts`):
  - database locale e outbox (ultima versione per chiave);
  - cursore di pull;
  - orologio logico ibrido (`src/hlc.ts`) con correzione dell'offset dal server;
  - riavvio dell'app: le risposte in volo vanno perse, lo stato persistito resta.
- **Server** (`src/server.ts`): `push_records` come transazione.
  - Assegna i numeri di sequenza all'inizio e diventa visibile al commit.
  - Applica un upsert condizionato: vince l'HLC maggiore e il perdente va in `record_history`.
  - Rifiuta gli stamp oltre `maxFutureSkewMs` nel futuro.
  - Il pull legge per cursore `server_seq` a pagine.
- **Rete** (`src/simulation.ts`): perdite, duplicati, ritardi (quindi riordini), dispositivi offline, salti dell'orologio. Al termine la rete «guarisce» e i dispositivi sincronizzano fino al punto fisso.

## Proprietà verificate (`src/invariants.ts`)
Gli oracoli si calcolano dalle **scritture**, non dal server.

| # | Proprietà |
|---|---|
| L | Liveness: dopo la guarigione il sistema arriva a un punto fisso |
| P1 | Convergenza: ogni dispositivo mostra esattamente lo stato del server |
| P2 | LWW: ogni chiave contiene la scrittura con l'HLC più alto |
| P2b | Nessun intento perso: l'ultima scrittura di ogni dispositivo per chiave arriva al server |
| P3 | Audit: ogni versione ricevuta è corrente o in `record_history` |
| P4 | Ordine di sessione: le scritture di un dispositivo sono stampate nell'ordine in cui sono state fatte |
| P5 | Orologi limitati: nessuno stamp memorizzato oltre la finestra consentita |

`test/alternatives.test.ts` dimostra che il simulatore **falsifica** le varianti scartate: cursore senza ordine dei commit, LWW per arrivo, ack per sola chiave. `test/coverage.test.ts` impone soglie minime di copertura dei percorsi rischiosi.

## Comandi
```
pnpm install
pnpm check                 # typecheck + test (300 scenari)
SIM_RUNS=50000 pnpm test   # prova lunga
```

## Ciclo di vita
È codice di **spike**. In R4 il simulatore e gli invarianti diventano la suite di test del pacchetto di sync (contro l'implementazione reale dietro `SyncAdapter`) e questa cartella si elimina (backlog SNW-240).
