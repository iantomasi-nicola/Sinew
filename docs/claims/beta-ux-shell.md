task: raffinazione UX del guscio (topbar, navigazione, titoli, stati, offline/PWA, Cerca), Altro, Impostazioni (tutte le sezioni), Stile, onboarding e stati vuoti globali; test di misura di coerenza su tutte le rotte
owner: sub-agente «beta-ux-shell»
branch: ai/beta/ux-shell (SOLO LOCALE, non pushato)
paths: apps/web/src/{shell,routes,styles,pwa,theme}/**, apps/web/src/features/{import,icu,scale,ai}/**, tools/e2e/tests/design-audit-shell.spec.ts, tools/e2e/tests/consistency.spec.ts
status: review
progress: 100%
updated: 2026-11-12
notes: backlog SNW-1070..1079, porte e2e 5450-5459. Non tocco today, foods, mealplan, pantry, shopping, progress, training, report, calendar, checkin.
metodo: (1) lettura DESIGN_SYSTEM e token + checklist skill design (critique, accessibility, design-system); (2) screenshot reali 390/820/1440 x forest/minimal/vivid di ogni rotta dell'area, guardati; (3) test e2e di misura (gutter, titolo, topbar, max-width, target 44, scroll laterale, contrasto) su TUTTE le rotte da routes.tsx; (4) correzioni con token/pattern @sinew/ui (additivi); (5) motion da token; (6) test + gate.

done: guardiano consistency.spec.ts (gutter, titolo, topbar, scala tipografica, larghezza di lettura, target, axe x3 palette su tutte le rotte); design-audit-shell.spec.ts (screenshot 3 larghezze x 3 palette, primo avvio e con dati); larghezza di lettura per rotta (handle.measure); distanza titolo/tab uniforme; Impostazioni a due colonne e palette a colonne uguali; Cerca accessibile (listbox/group/option); RouteError e 404 spiegati; test shell-states; docs DESIGN_SYSTEM; backlog SNW-1070..1076.
screenshot prima/dopo: scratchpad shell/before e shell/after (sessione).
