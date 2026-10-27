task: R2 Dominio (Quantity, Money, ledger di magazzino, schemi Zod)
owner: sessione Claude «01EdSFFM» (secondaria dal 27/10 sera: l'utente ha nominato principale la sessione sinew-b5; l'etichetta «AI principale» che c'era qui è stata corretta dalla principale, il resto della prenotazione è invariato)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/domain (e packages/data per gli schemi dei record di dominio)
status: in-progress
updated: 2026-10-27
notes: Fatti (27/10 sera): Quantity e conversioni (da Codex, ADR 0007), Money e Price con provenienza, calendario, ledger di magazzino e proiezioni con property test (ADR 0008), Result unico per dominio e dati. IN CORSO: entità di dominio per la fetta B2 — Nutrients con «sconosciuto ≠ 0» e copertura, Food (per 100 g/ml, pezzo e confezione dichiarati), Recipe (porzioni, scala, nutrienti, costo parziale) — solo packages/domain, funzioni pure con test. Poi: schemi Zod dei record di dominio in packages/data, senza cambiare le API esistenti.
Per la principale (non faccio io, è `supabase/`): (1) avevo scritto in parallelo un server equivalente (poi scartato in favore del tuo, più completo); due idee da riprendere se vuoi: un controllo negativo deterministico (la stessa funzione SENZA il lock deve far saltare una riga al puller per cursore, così il test dimostra di vedere il difetto) e un limite di dimensione per record (oggi il README dice «nessun limite oltre il corpo della richiesta»). (2) Una copia del mio lavoro scartato è solo locale e non pushata: non serve recuperarla.
