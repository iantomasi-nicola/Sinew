task: Raffinazione UX area Corpo (Check-in, Progress, Energia, Report, Calendario, Allenamento) - SNW-1060..1069
owner: sub-agente «ux-corpo» (Sonnet) per la principale
branch: ai/beta/ux-corpo (SOLO LOCALE, non pushato)
paths: apps/web/src/features/{checkin,progress,training,workout,race,report,calendar}, tools/e2e/tests/design-audit-corpo.spec.ts, tools/e2e/tests/support/layout-checks.ts
status: done
progress: 100% - lint, typecheck, test web 1152, build+budget (JS 105,2 KB), e2e area 121+9 passati, spec di misura verde su 390/820/1440 ricco e vuoto
updated: 2026-11-12
notes: |
  Metodo: spec design-audit-corpo (24 rotte/fogli x 3 larghezze x dati ricchi e vuoti) con misure in support/layout-checks.ts:
  bordo sinistro (titolo/card/liste), bordo dei titoli di sezione, scala tipografica sui token, numeri ripetuti, testo troncato,
  titolo su piu righe, distanza tra card sorelle (piu axe, target 44, scroll laterale gia presenti). Screenshot prima/dopo in
  scratchpad/ux-corpo/{before,after}.
  Difetti trovati e corretti:
  1 Report: titolo «Report della settimana» su 2 righe a 390 px accanto a «Condividi» -> «Report settimanale».
  2 Programma > editor: la durata totale compariva 3 volte (display, Durata, Lavoro) e «Recupero 0 s» -> Explanation mostra Lavoro/Recupero solo se c'e recupero.
  3 Editor: titolo «Passi» fatto a mano (blockHead/blockTitle, 4 px fuori asse dagli altri) -> componente Section con action; CSS morto rimosso.
  4 Gara: passo identico ripetuto in 10 righe -> passo costante: la riga da il totale progressivo, il passo medio sta nei Facts; invariata la modalita negative split.
  5 Plurali sbagliati («1 allenamenti», «1 giorni su 7») -> frasi senza plurale («Allenamenti da oggi alla gara: 1», «Giorni con i passi: 1 su 7»).
  6 Massimali e Obiettivi: bottone pieno a sinistra in riga propria, diverso da Registro/Programma -> azione primaria nell'intestazione (un'azione per schermata, stesso posto).
  Falsi positivi esclusi dalle misure: contenuto di Disclosure aperti, colonna laterale su tablet/desktop, titoli di EmptyState.
  Restano nel backlog SNW-1060..1064.
  Secondo giro (richiesta del coordinatore, SNW-1060..1064 corretti invece che rimandati):
  7 Check-in: il giorno e il DayStrip unico (settimana, frecce, niente picker nativo); DayStrip segue il valore scelto da fuori (additivo, con test); pickDay e2e pagina anche in avanti.
  8 Massimali: un solo livello di tab: Massimali, Obiettivi (azione nel titolo di sezione) e Zone di corsa (ripiegabile, ?tab=zones lo apre); Elimina dentro un ripiegabile per riga con ConfirmAction.
  9 Gara: Modifica (secondaria) ed Elimina (a parte) in una ActionBar; Aggiungi gara nell intestazione.
  10 Etichette su due righe corrette (Pesate, Non registrati, Volume forza, Sulla settimana prima, DOMS, Energia mangiata media); nuova misura labelWraps legge le righe del testo.
  11 Misure estese al Workout Live (pronto, serie, recupero, pausa, conferma, riepilogo; senza scala tipografica perche usa clamp propri) e colonneEdge su tablet/desktop al posto dell esenzione; i falsi positivi sono risolti con filtri precisi (titoli eyebrow, checkVisibility, blocchi di primo livello).
  Backlog residuo: SNW-1064 (altre aree), SNW-1065 (foglio massimale).
