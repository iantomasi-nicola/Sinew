task: audit e rifinitura «premium» delle schermate nuove della settimana (report, calendar, progress/photos, settings/scale, settings/import + quarantine, Energia fattoriale, Piano pasti sgarro/«Salva come ricetta»/FillSheet, editor alimento, Foto), backlog SNW-1000..1009
owner: sub-agente «beta-design-audit»
branch: ai/beta/design-audit (SOLO LOCALE, non pushato)
paths: apps/web/src/features/{report,calendar,progress,scale,import,energy,mealplan,foods}/*.css|tsx (solo presentazione), packages/ui/src (solo se un pattern ripetuto manca), tools/e2e/tests/design-audit.spec.ts
status: review
progress: 100%
updated: 2026-11-11
notes: porte e2e 5380-5389.

done (prima -> dopo, per schermata; shot in scratchpad/audit/shots/{before,after}):
- Energia (scheda a riposo, osservato, obiettivo, fattoriale): il numero «1974 kcal/giorno» era tutto in corpo display e a 820 px toccava il bordo della scheda; ora la cifra è display e l'unità «kcal/giorno» è piccola e in tono secondario (Metric `unit`, come nel Report). Copia «1 corse / 1 sessioni» (plurale sbagliato) riscritta senza plurale: «Esercizio, corse stimate dalla distanza: 1; sessioni dalle kcal dell'orologio: 0», «Sessioni senza stima: 1». Messaggio `energy.kcalDay` sostituito da `energy.kcalDayUnit`.
- Foto progressi: la riga di privacy era un paragrafo fluttuante, ora `Callout`; lo stato vuoto ripeteva il bottone «Aggiungi foto» dell'intestazione (due azioni uguali), ora una sola; il confronto a 1440 px era due foto da ~480 px a sinistra con metà pagina vuota, ora coppia da 448 px centrata con i selettori sopra.
- Report: il link «Foto dei progressi» era un bottone testuale isolato in fondo; ora riga `List` con motivo e chevron, come in Altro.
- Import › rapporto: «0 in quarantena · 0 tolti per decisione · 0 non dati» ripetuto per ogni famiglia; ora si dicono solo le parti diverse da zero («2 importati», «0 importati · 1 in quarantena»).
- Import › quarantena: la riga conflitto ripeteva il nome («Obiettivo nutrizionale / Obiettivo nutrizionale · Modificato in Sinew»); ora una sola volta.
- Verificate senza difetti (axe, target >= 44 px, nessuno scroll laterale a 390/820/1440): Calendario, Bilancia, Piano pasti (fogli «Ho mangiato altro», voce con «Salva come ricetta», «Riempi i buchi» verso i limiti), editor alimento (ruolo/porzione), Foto (foglio e dettaglio).
- Test: Import.test (famiglie senza zeri), Report.test (riga Foto), Energy.test aggiornato; e2e tools/e2e/tests/design-audit.spec.ts (fotografa tutte le schermate con E2E_SHOTS e controlla scroll/axe/target); fake Bluetooth e backup legacy con impostazioni spostati in support/.
non fatto, in backlog: SNW-1000..1007 (docs/LEGACY_MAP.csv).
