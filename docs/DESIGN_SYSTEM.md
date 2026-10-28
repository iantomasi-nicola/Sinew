# DESIGN_SYSTEM — Sinew

Stato: direzione definita, **implementazione in R5**. Identità e naming in `docs/BRAND.md`; anteprima in `docs/brand/brand-preview.html`.

## Direzione
Tecnico/sobrio, premium, minimale. Riferimenti dichiarati dall'utente: app Google e Samsung (organizzazione, usabilità, velocità, cura), intervals.icu come esempio di serietà tecnica con grafica da evitare. **Solo tema scuro. Nessun blu** nelle interfacce (né blu scuro né sfumature). Accento come richiede Material Design: ruoli colore generati con *Material Color Utilities* (HCT) da un seed non blu.

## Colore (concept Sinew, seed rame `#B8641F`)
Ruoli generati (tema scuro): primary `#FFB786`, onPrimary `#502400`, primaryContainer `#723600`, secondaryContainer `#5B4130`, tertiary `#C9CA94`, surface `#18120F`, surfaceContainerLowest `#120D0A` … Highest `#3A3330`, onSurface `#ECE0DA`, onSurfaceVariant `#D7C3B7`, outline `#9F8D83`. Contrasti verificati: primary/surface 10,9:1; onSurface/surface 14,3:1; onPrimary/primary 7,8:1; outline/surface 5,8:1. Neutri caldi (tinta 25–140°, nessuna nella fascia blu). Il colore di errore (`#FFB4AB`) non coincide con alcun accento. **La palette definitiva si rigenera dal seed con lo script dei token, non si scrive a mano.**

## Tipografia
Roboto Flex (variabile) per titoli e testo; cifre tabulari per i dati; mono (Roboto Mono) per micro-dati. Font auto-ospitati (niente CDN: privacy, offline, CSP).

## Token, componenti, layout e movimento

- **Token come fonte unica** (formato DTCG JSON → CSS custom properties + tipi TS): colore (ruoli Material 3 generati da un seed non blu; solo scuro), tipografia, spaziatura (griglia 4 px), raggi, elevazione, **motion** (durate/curve a molla ispirate a Material 3 Expressive ma con un carattere proprio), z-index, breakpoints.
- Test automatici sui token: **contrasto WCAG AA** per ogni coppia semantica del tema scuro; nessun colore fuori token (stylelint); niente `!important`.
- Componenti (tutti con stati loading/empty/error e tastiera): Button, IconButton, Chip/Segmented, Switch, Field, **QuantityField**, Sheet/Dialog, Menu, Tabs, List/Row, Surface, Pill, Ring/Meter, Toast con Undo, EmptyState, Skeleton, **ProvenanceBadge**, **ProposalReview** (conferma delle proposte AI), set di grafici (linea, barre, anello, zone, sparkline).
- **Layout per dispositivo, non UI mobile ingrandita**: telefono (bottom bar, fogli a tutta altezza), tablet (rail + due colonne), desktop (rail/sidebar, pannelli laterali, tastiera, command palette).
- **Movimento**: spring e shape morphing con parsimonia, solo dove spiega un cambiamento; `prefers-reduced-motion` rispettato da un solo hook/token; mai animazioni che ritardano un'azione.
- Regole del vecchio progetto che **restano** (le hai ripetute più volte): nessun bordino decorativo colorato, nessun numero ripetuto nella stessa schermata, sezioni ripiegabili chiuse di default, niente "messo a caso".

## Regole UX permanenti
- **Aprirla meno**: cattura passiva dei dati, precompilazione da abitudini, conferme a un tocco, niente schermate intermedie.
- Organizzazione prevedibile (barra inferiore su telefono, rail su tablet/PC), azioni principali sempre nello stesso punto; le qualità dei riferimenti diventano **metriche** (tocchi per azione, tempo di risposta).
- Nessun bordino/filetto decorativo colorato; superfici tonali a 5 livelli; ombre minime.
- Un numero compare una sola volta per schermata; sezioni ripiegabili chiuse di default.
- Icone proprietarie su griglia 24 px, un solo set.
- Ogni componente ha stati loading/empty/error, tastiera e focus visibile; bersagli ≥ 44 px su touch.
- Approvazione dello style guide: lo presento alla release di R5 (staging) e raccolgo la reazione dell'utente prima di proseguire con le schermate di dominio; non è un blocco preventivo.

## Direzione visiva aggiornata (utente, 28/10/2026) — «super moderna», glass
Il design non deve sembrare «Material Design Google classico». Riferimento dell'utente: il **vecchio Engine**, in particolare il **menu dello smartphone «mezzo glass di Apple e mezzo Material»** e gli altri elementi con **blur e vetro** (glassmorphism sobrio: superfici traslucide con sfocatura dello sfondo, bordo di luce sottile, profondità per strati). Deve essere **moderna anche a livello visivo**, restando premium, tecnica e sobria. Regole: barra di navigazione inferiore (telefono) e rail (tablet/desktop) in vetro (`backdrop-filter: blur()` + superficie traslucida da token, con ripiego opaco dove il blur non c'è e per `prefers-reduced-transparency`); intestazioni e pannelli sovrapposti (fogli, barre azioni, popover) in vetro; le card di contenuto restano tonali e leggibili (contrasto AA misurato SULLO sfondo reale, mai testo su blur incerto); niente bordini decorativi colorati; accento rame con parsimonia; solo scuro, nessun blu, nessun rosa. Recuperare dal vecchio Engine l'aspetto della barra e degli elementi in vetro come **riferimento visivo** (non il codice: niente `!important`, niente override). Token nuovi per vetro (blur, opacità, bordo di luce) in `packages/tokens`.
