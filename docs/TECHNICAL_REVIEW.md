# Revisione iniziale — 27/10/2026

Base analizzata: `8ff2c02e1eea400db4ff0af16a14a6942e953092`, invariata anche su
`origin/main` al fetch. Letti regole, handoff, specifica, roadmap, architettura,
ADR, processo scientifico, audit legacy, backlog e design system.
Il vecchio Engine non è stato riesaminato né modificato: le sue misure restano
quelle dichiarate nell'audit precedente.

## Risultato

Il progetto ha una direzione definita, ma alla base analizzata non aveva app,
manifest, CI o test. Le scelte scritte sono requisiti e ipotesi, non capacità
già verificate. Questo primo incremento aggiunge solamente il runner TypeScript
strict/Vitest/fast-check, la definizione CI, un modello locale del cursore e un
trasporto deterministico per R1. Verifica locale: 20 test verdi, con 1.000 casi
generati riproducibili. Il branch è inviato a GitHub; lettura dell'esito Actions
bloccata dal CONNECT 403 del proxy a `api.github.com`.

## Rischi da chiudere prima di costruire sopra

| Priorità | Evidenza | Conseguenza e lavoro |
|---|---|---|
| Alta | `ARCHITECTURE.md` §2.3 e ADR 0002 propongono `server_seq` con sovrapposizione fissa, senza un limite dimostrato al ritardo di commit. | Una transazione lenta può sparire dai pull futuri. Controesempio eseguibile in `spikes/sync/cursor.test.ts`; scegliere e provare una garanzia di visibilità prima dell'adozione. |
| Alta | L'HLC viene descritto come risoluzione dei conflitti «senza fidarsi dell'orologio», ma incorpora tempo fisico e manca un protocollo dettagliato. | Specificare ordinamento totale/tie-break, ricezione di timestamp remoti, clock skew, rifiuti e recupero dell'outbox. L'HLC da solo non stabilisce quale modifica concorrente esprima l'intento più recente. Non ancora testato. |
| Alta | Primo collegamento e punto di ripristino sono descritti, ma non esistono stati eseguibili né prove. | Scrivere scenari di interruzione, retry e ripristino prima di consentire sovrascritture. Restano da definire anche tombstone, retention e rientro di dispositivi offline a lungo. |
| Media | La roadmap blocca tutto R0 su account cloud; il suo stesso contenuto include attività puramente locali. | Toolchain, test, monorepo, lint e shell locale possono avanzare subito. Il collaudo cloud/deploy resta dipendente da account e credenziali; R0 non è completata. |
| Media | La roadmap include ancora scontrino e batteria/sonno, rimossi nelle decisioni del prodotto; l'audit tratta alcune formule legacy come già scelte. | Allineare la roadmap alle esclusioni già deliberate e ribadire che R-SCI non ha adottato formule. Nessun coefficiente scientifico entra in questo incremento. |
| Media | Handoff e setup citano ancora `engine2`, Claude e il primo push, mentre la checkout è Sinew. | Aggiornare lo stato operativo; non dedurre visibilità della repo o autorizzazioni di scrittura dall'accesso Git in lettura. |

## Ordine di lavoro

1. R1: rendere riproducibili i rischi del protocollo, iniziando dal cursore (questo incremento).
2. R0 locale: struttura dei pacchetti e confini verificati dal lint, shell PWA e test browser. La definizione CI iniziale non equivale a CI remota verde.
3. R1: simulatore di rete e confronto misurato degli adapter; ADR solo dopo le prove.
4. R-SCI: revisione delle fonti e registro; in seguito implementazioni numeriche indipendenti.
5. R2–R4: dominio, persistenza e integrazione Supabase con isolamento a due utenti.

Cloudflare, Supabase e gli account di prova richiedono verifiche specifiche quando
si affrontano quelle integrazioni. Le loro credenziali non servono a questi test.

## Criterio di qualità

Usare effort alto per architettura, sync, sicurezza e revisione; medio per cambi
circoscritti. Nessuna equivalenza di qualità tra nomi di modelli viene assunta:
contano controesempi, test pertinenti, fonti scientifiche lette e revisione del diff.
I risultati del modello di R1 non dimostrano convergenza di un'applicazione reale.
