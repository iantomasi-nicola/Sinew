# ADR 0007 — Quantità note e conversioni dichiarate

**Stato:** Implementata nel primo incremento R2 sul branch di sviluppo; integrazione
su main soggetta ai controlli e alla review previsti. Nessuna PR aperta automaticamente.

## Contesto

Alimenti, ricette e scorte richiedono unità esplicite. Una quantità sconosciuta non
può essere zero; volume, massa, pezzi e confezioni non sono intercambiabili senza
un rapporto riferito al prodotto. Il dominio non deve dipendere da UI, rete,
storage o librerie di validazione dei dati in ingresso.

## Decisione

- `Quantity<Unit>` è un valore nominale immutabile, creato tramite factory con
  quantità finita e non negativa. Le unità iniziali sono `g`, `kg`, `ml`, `l`,
  `piece`, `pack`. Sono ammessi pezzi e confezioni frazionari.
- Le factory e le operazioni restituiscono `Result`, con errori espliciti; non
  lanciano eccezioni per input di dominio non valido. `null` non è una quantità.
- Solo le conversioni SI entro la stessa dimensione sono automatiche.
- `Conversion` dichiara che due quantità positive di dimensioni diverse sono
  equivalenti (es. 100 ml = 80 g oppure 1 confezione = 6 pezzi). È reversibile,
  ma non modifica la definizione SI delle unità e non cerca catene di conversioni.
- Il chiamante associa il rapporto al prodotto corretto; non c'è un registro
  globale delle densità o del peso dei pezzi. La persistenza del rapporto e la sua
  provenienza entrano nel modello di prodotto, non in questa primitiva numerica.
- Somma e scala mantengono l'unità di sinistra/originale. La somma richiede una
  conversione esplicita preliminare per quantità di dimensioni diverse.
- Quantità fisiche usano numeri JavaScript; conversioni numericamente non
  rappresentabili (inclusi fattori intermedi estremi) restituiscono `out-of-range`.
  Non viene promessa aritmetica decimale esatta; i test delle conversioni valutano
  l'errore relativo entro la precisione floating point. Il denaro avrà aritmetica
  separata su unità minime intere.

## Verifica e limiti

27 test dedicati, inclusi 600 casi generati: conversioni numeriche note, inversa
con densità dichiarata, pezzi e confezioni frazionarie, nessuna conversione
implicita, input invalidi, mutabilità e range. Non sono formule fisiologiche.
Gli adapter dovranno validare i dati esterni con Zod e ricostruire i valori tramite
le factory; un cast TypeScript o un JSON non costituiscono validazione.

L'API è esportata da `packages/domain/src/index.ts`. Una successiva PR che cambia
questo contratto richiede aggiornamento ADR e label `contract`, secondo le regole
del progetto; non si crea una PR senza richiesta dell'utente.
