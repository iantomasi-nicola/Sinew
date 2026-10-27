# @sinew/domain

Dominio puro di Sinew, senza dipendenze runtime. In questo incremento R0 è
predisposto il confine del pacchetto; i modelli entrano in R2 con test indipendenti.

- Import locali ammessi; UI, storage, rete e dipendenze esterne vietati dal lint,
  anche tramite alias, export e import di tipi.
- La compilazione del pacchetto non include tipi DOM o Node.
- Tempo e casualità devono essere parametri espliciti delle funzioni di dominio.
- I test stanno in `test/`, usano fixture sintetiche e possono impiegare Vitest e
  fast-check forniti dalla radice; non fanno parte dell'API runtime.
- Gli adapter ai confini esterni valideranno i dati con Zod: questo pacchetto resta
  indipendente dallo storage, dai provider e dalla libreria di validazione.

L'API pubblica passa da `src/index.ts`. Per verificare tutto dalla radice:
`pnpm check`. I test del lint in `tooling/lint-boundaries.test.ts` provano sia
gli import vietati sia le dipendenze consentite.
