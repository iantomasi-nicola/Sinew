# R1 — primo esperimento sul cursore

Questo incremento verifica un rischio della proposta in `docs/adr/0002-sync.md`.
Non implementa il motore di sync e non ne seleziona uno.

## Esecuzione

Dalla radice della repo, con Node indicato in `.node-version` e pnpm indicato
in `package.json`:

```sh
pnpm install --frozen-lockfile
pnpm check
```

Nel cloud già preparato, attivare prima gli strumenti con
`source /workspace/sinew-tools/activate.sh`.

## Controesempio

1. La transazione A alloca `server_seq = 1` e resta aperta.
2. B alloca `server_seq = 2` e fa commit.
3. Il client legge B e avanza il cursore a 2.
4. A fa commit; il successivo pull `server_seq > 2` non la vede.

Una sovrapposizione fissa di W valori non basta: prima del commit di A possono
terminare più di W altre transazioni. I test verificano esplicitamente la perdita
nel modello, anche con W = 1, 8 e 32, e con finestre e ordini generati.
Due property test sul cursore eseguono 200 casi ciascuno con seed riproducibili.

**Il verde dimostra il controesempio, non la sicurezza del protocollo.** La lettura
completa dopo tutti i commit è un oracolo limitato alla visibilità di queste righe
immutabili: non è una soluzione di sync approvata né un test di concorrenza reale.

## Trasporto deterministico

`network.ts` espone `DeterministicNetwork` e `replayNetwork`. Le azioni esplicite
sono `send`, `deliver`, `drop`, `duplicate`; scegliere quale consegna eseguire
permette di riordinare i messaggi. Non consegnare i messaggi a un destinatario
simula una disconnessione. Ogni azione è registrata in una traccia riproducibile.
Non ci sono timer reali, casualità nascosta, retry automatici o rete reale.

Ogni copia ha un `deliveryId` unico e conserva il `messageId` originale. Payload,
queue e tracce sono clonati per impedire mutazioni accidentali tra mittente,
destinatario e test. Gli input sono DTO sintetici clonabili, non dati esterni.

I 12 test del trasporto verificano perdite/duplicati/riordini, replay, immutabilità
delle copie e contabilizzazione di ogni consegna. Tre property test eseguono altri
200 casi ciascuno. Un insieme append-only sintetico converge dopo un **reinvio
completo esplicito** e la consegna di tutti i messaggi rimasti; controlli negativi
mostrano la perdita senza reinvio e il doppio conteggio di un ricevitore non
idempotente. Sono prove del banco di test, non di un adapter applicativo.

## Limiti e passo successivo

Il modello separa allocazione e visibilità, con una riga sintetica per transazione.
Non include Postgres, RLS, paginazione, aggiornamenti, cancellazioni, HLC, outbox,
riavvio o primo accesso. Non usa dati personali né servizi cloud. Il trasporto
è indipendente da questo modello e non introduce ancora clock skew o crash.

Prima di adottare un cursore, serve un protocollo con una garanzia esplicita
sull'ordine di visibilità o un recupero delle lacune dimostrato. R1 deve ancora
confrontare RxDB, PowerSync, ElectricSQL e l'opzione custom; introdurre adapter
comparabili collegati al trasporto, clock skew e recovery; e poi
verificare il candidato nel database reale. Nessun prodotto esterno è stato
valutato sperimentalmente in questo incremento.
