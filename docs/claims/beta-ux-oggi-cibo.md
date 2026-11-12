task: raffinazione UX completa dell'area Oggi + Cibo (alimenti, ricette, Piano pasti, Dispensa, Spesa), backlog SNW-1050..1059
owner: sub-agente «ux-oggi-cibo»
branch: ai/beta/ux-oggi-cibo (SOLO LOCALE, non pushato)
paths: apps/web/src/features/{today,foods,mealplan,pantry,shopping}, packages/ui/src (Section, List, Field, PageHeader: modifiche di sola presentazione), tools/e2e/tests/design-audit-oggi-cibo.spec.ts + support/layout-checks.ts
status: review
progress: 100%
updated: 2026-11-12
notes: porte e2e 5430-5439. Screenshot prima/dopo in scratchpad/oggi-cibo/{before,after} (390/820/1440, dati ricchi e vuoti, 30 rotte e fogli).

metodo: spec design-audit-oggi-cibo (30 rotte/fogli x 3 viewport x dati ricchi/vuoti = 180 viste) con misure: bordo sinistro titolo/sezioni/schede, scala tipografica dei token, altezza righe affini, numeri ripetuti, testo tagliato/vedove, bottoni 44 px, header titolo+azione, scroll laterale, axe.

difetti trovati e corretti (schermata, cosa, misura):
- OVUNQUE (Section): il titolo di sezione partiva a +4 px dal bordo delle schede e del titolo di pagina (20 vs 16 px a 390; 296 vs 292 a 1440) e l'azione a destra rientrava di 12 px; le righe-titolo con un bottone da 44 px erano alte 44 invece di 32. Ora titoli sul bordo, azione di testo che finisce dove finiscono le schede, riga titolo sempre 32 px. Prop `flush` eliminata (era l'unica differenza) e tolta dai 46 usi.
- Oggi: due azioni nel titolo di sezione (tonale «Ho mangiato altro» + «Piano»), che deformavano la riga; ora una sola azione nel titolo, «Ho mangiato altro» è nella scheda (e nello stato vuoto). Link «Imposta i limiti» alto 15 px -> 44 px (SNW-1072 del coordinatore).
- Spesa, modalità negozio: bottoni-titolo delle righe alti 23 px -> 44 px (SNW-1073 del coordinatore); test dedicato.
- Alimenti: titolo + due righe di bottoni sotto; ora un'intestazione identica a Ricette (azione primaria piena + secondaria tonale; la fotocamera è un'icona con nome accessibile).
- Editor alimento: due bottoni pieni nella stessa vista («Foto o galleria» e «Salva»); ora «Foto o galleria» è tonale (una sola azione piena).
- Editor ricetta desktop: campi larghi 1090 px; ora colonna di lettura (--layout-content).
- Piano pasti: «Annulla/Ripeti» grigi e disabili sempre presenti nella barra; compaiono solo quando c'è qualcosa da annullare/ripetere. «Fuori piano»: bottone tonale nel titolo -> azione di testo.
- Dispensa › scheda alimento: «In casa 137 g» e «Riservato dal piano 137 g» (stessa cifra due volte quando il piano riserva tutta la scorta) -> «Tutto» (test Pantry).
- Vedove («…da te.» su una riga sola) nelle note dei campi, sottotitoli e descrizioni: text-wrap balance/pretty.
- Falsi positivi scartati dopo verifica a occhio: «gio 12 nov»/«Ordina» (testo solo per lettori di schermo), righe di altezza diversa per contenuto diverso.

test: 9 e2e dell'area (3 viewport) verdi; unit web 1152+1 verdi; ui verdi; lint e typecheck puliti.

non fatto, in backlog (docs/LEGACY_MAP.csv): SNW-1050..1057.
