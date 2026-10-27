task: R2 Dominio (Quantity, Money, ledger di magazzino, schemi Zod)
owner: sessione Claude «01EdSFFM» (secondaria dal 27/10 sera: l'utente ha nominato principale la sessione sinew-b5; l'etichetta «AI principale» che c'era qui è stata corretta dalla principale, il resto della prenotazione è invariato)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/domain (e packages/data per gli schemi dei record di dominio)
status: in-progress
updated: 2026-10-27
notes: Fatti (27/10 sera): Quantity e conversioni (ADR 0007), Money/Price, calendario, ledger e proiezioni (ADR 0008), Result unico, nutrienti con sconosciuto≠0 e copertura, Food, Recipe; in packages/data i ponti domain-records (foods, stock_movements, planned_consumption) con 100 test nuovi. Cambi alle API: packages/domain ha ora gli export di nutrition/food/recipe e `isUnit`; packages/data esporta DOMAIN_COLLECTION_SCHEMAS e le coppie *ToData/*FromData. Da decidere dalla principale: id dentro `data` obbligatoriamente uuid minuscoli (vecchi id non-uuid finirebbero in quarantena); nutrienti con chiavi sconosciute scartati in lettura. Prossimo: collection recipes, piano pasti (totali del giorno/settimana e costo) e lista della spesa come funzioni pure.
