# Handoff per Sonnet — UI, direzione visiva e testi UX

**Stato: task riservati, nessun agente Sonnet avviato.** L'utente chiede di lasciare
a Sonnet i lavori più adatti. Questa è una ripartizione proposta per competenza e
preferenza, non il risultato di un benchmark tra modelli.

## Prima di lavorare

Leggere `CLAUDE.md`, `AGENT_HANDOFF.md`, `PRODUCT_SPEC.md`, `DESIGN_SYSTEM.md`,
`BRAND.md` e gli ADR. Verificare branch e stato attuale: il lavoro Codex è sul
branch `ai/codex/r1-sync-cursor-review`, non necessariamente su main.
Usare la checkout del proprio task cloud; non creare worktree salvo richiesta.

## Ambito riservato — R5 / SNW-240

1. Proposta e revisione della style guide Sinew: rame Material 3, un solo tema
   scuro, niente blu, superfici tonali, font auto-ospitati, gerarchia numerica.
2. Token DTCG e componenti in `packages/ui`, quando la struttura R0 è disponibile.
   Verificare contrasto, tastiera, focus, reduced motion e stati empty/error/loading.
3. Testi UX IT/EN: provenienza dei numeri, conferme per modifiche dati, conflitti,
   recupero offline e indicatore di backup. Non promettere salvataggio cloud quando
   non è stato confermato; distinguere dato misurato e stima.
4. Verifica visiva a 390, 820 e 1440 px. Layout specifici per telefono, tablet e
   desktop. La reazione dell'utente alla style guide su staging precede le schermate
   di dominio, come previsto da R5.

## Coordinamento

Codex lavora su toolchain/root config, `spikes/sync`, dominio e persistenza/test.
Non modificare questi percorsi in parallelo. Prima di aggiungere dipendenze o
cambiare i manifest root, coordinare l'intervento con la sessione attiva.
`apps/web` resta da assegnare esplicitamente quando si avvia la shell: le sue
fondamenta tecniche e la rifinitura visuale non vanno modificate da due sessioni
contemporaneamente. Documentare decisioni e nuovi task nel backlog.

Il primo incremento contiene modelli di test, nessun motore di sync né app.
Non assumere le caratteristiche della proposta architetturale come già funzionanti.
Non scegliere formule scientifiche nel lavoro UI: usare solo il registro R-SCI,
attualmente vuoto, e fixture sintetiche chiaramente etichettate.

## Consegna attesa

Commit atomici sul branch assegnato, verifiche realmente eseguite, screenshot e
risultati dei viewport quando esiste una UI, limiti dichiarati e handoff aggiornato.
Niente PR senza richiesta, niente merge su main senza CI/review, produzione solo
con conferma esplicita. Non serve aspettare account cloud per elaborare la proposta
visiva locale; il deploy e le prove sui dispositivi reali sono passaggi distinti.
