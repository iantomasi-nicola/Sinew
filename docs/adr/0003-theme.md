# ADR 0003 — Tema scuro unico e sistema colore Material 3

**Stato:** Accettata (27/10/2026)

## Contesto
L'utente vuole un'estetica tecnico/sobria vicina alle app Google e Samsung, solo tema scuro, nessun blu (neanche blu scuro o sfumature), accento "come lo vuole Material Design".

## Decisione
Un solo tema scuro. Ruoli colore generati con Material Color Utilities (HCT) da un seed non blu (rame `#B8641F`); neutri caldi con tinta 25–140°; token come fonte unica; test automatico di contrasto WCAG AA su ogni coppia semantica. I token restano predisposti per aggiungere un tema chiaro in futuro, ma non lo si costruisce ora.

## Conseguenze
Un solo tema da curare. Limite noto: in pieno sole il tema scuro è meno leggibile.
