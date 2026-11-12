task: chiusura dei difetti di design rimasti dall'audit (SNW-1000..1007): List a due livelli, selettore di giorno unico, etichetta Stima/Inserite, quarantena, tasselli Report, glifo provenienza, calendario, chiave bilancia
owner: sub-agente «beta-design-followups»
branch: ai/beta/design-followups (SOLO LOCALE, non pushato)
paths: packages/ui/src/components/{List,DayStrip,ProvenanceBadge}*, apps/web/src/features/{report,calendar,progress,scale,import,mealplan,training,shopping,pantry}/*.css|tsx, tools/e2e/tests/design-audit.spec.ts
status: review
progress: 100%
updated: 2026-11-12
notes: backlog SNW-1030..1039, porte e2e 5410-5419.

done (SNW-1000..1007 chiusi):
- 1000 List: riga a flex-wrap, valore e azione scendono sotto il titolo quando il testo scende sotto 8 rem (nessun titolo su 3 righe); Spesa/Dispensa/altre schermate invariate (confronto pixel prima/dopo); controllo e2e tallRowTitles (mealplan.spec, design-audit).
- 1001 DayStrip unico in @sinew/ui con settimane interne (anchor, format, origin, max); DayPick e WeekStrip eliminati; Foto usa il selettore (niente date nativo; giorni futuri disabilitati); pickDay negli e2e; mondayOf esportato dal dominio (solo export) e ri-esportato da mealplan.ts.
- 1002 Section «Da dove vengono le kcal» in FreeFields. 1003 ActionBar compact + stato vuoto senza riga. 1004 Facts con note (limite sulla seconda riga). 1005 marca di provenienza SVG. 1006 legenda breve sempre visibile + dettaglio chiuso, glifi 16 px, righe vuote basse. 1007 chiave bilancia in Disclosure chiuso quando salvata.
- gate: lint, typecheck, vitest ui/web, build, budget JS 105.1 KB, e2e (design-audit, calendar, report, scale, import-quarantine, progress-photos, mealplan, training, foods, shopping, pantry).
backlog nuovo: SNW-1030..1033.
