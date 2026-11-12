task: ritmo verticale e Piano pasti giorno (barra sticky fuori posto, tabella Pianificato/Mangiato compatta, azioni del giorno/pasto) + audit dei gap in tutta l'app, backlog SNW-1080..1089
owner: sub-agente «beta-ux-rhythm»
branch: ai/beta/ux-rhythm (SOLO LOCALE, non pushato)
paths: apps/web/src/shell, apps/web/src/features/mealplan (presentazione), apps/web/src/features/*/*.css (solo spaziature), packages/ui/src (solo additivo), tools/e2e/tests/support/layout-checks.ts, tools/e2e/tests/design-audit-rhythm.spec.ts
status: review
progress: 95%
updated: 2026-11-12
notes: porte e2e 5460-5469. Fatto: barra sticky verificata (NON e un bug: a top 0 a ogni scroll in Chromium anche con touch; lo screenshot a pagina intera la ripete dove sta lo scroll, come nello screenshot dell utente; test di guardia in design-audit-rhythm); riepilogo giorno compatto con un solo stato (Gaps non ripete il mangiato se uguale al previsto); menu pasto con nomi (sheet=meal) al posto di copia/incolla nella vista Giorno; Modelli come bottone testo; gap 36->20/24 (toolbar Piano, calendario, impostazioni, Vai a); Disclosure flush (additivo) e Salta oggi nel Check-in; Report a righe di pari altezza; misure rhythmProblems in layout-checks.ts; spec design-audit-rhythm. Backlog SNW-1080..1084.
