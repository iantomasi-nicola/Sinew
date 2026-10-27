# ADR 0005 — Migrazione e convivenza col vecchio Engine

**Stato:** Accettata (27/10/2026)

## Contesto
L'utente vuole migrare tutto (foto incluse) e far convivere vecchio e nuovo finché Sinew non è utilizzabile.

## Decisione
Importatore a senso unico vecchio → nuovo, ripetibile e idempotente (UUIDv5 da percorso+id vecchio), con parser tolleranti, quarantena per ciò che non si interpreta, dry-run con confronto di totali, e **possesso per record**: un record modificato in Sinew non viene più sovrascritto dagli import successivi (finisce in un rapporto di conflitti). Sorgente: file di backup JSON + accesso in sola lettura al vecchio progetto Supabase (in memoria, password non salvata) per documenti e foto. **Nessuna sync bidirezionale tra i due modelli di dati**: sarebbe un accrocchio. Al cutover il vecchio diventa sola lettura.

## Conseguenze
Il vecchio Engine non viene mai modificato.
