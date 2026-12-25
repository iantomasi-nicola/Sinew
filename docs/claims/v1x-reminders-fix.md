task: SNW-4601/4602 promemoria misure -> /progress/measures + registro test di corsa
owner: Claude sub-agente (sessione cloud 25/12)
branch: ai/v1x/reminders-fix (SOLO LOCALE, non pushato)
paths: apps/web/src/features/nutrition/reminders, packages/domain (runtest), packages/data (run-test-records), apps/web/src/features/runtests, apps/web/src/features/progress/sub-screens.tsx
status: review
progress: 100%
updated: 2026-12-25
notes: fatto. Promemoria misure -> /progress/measures. Nuova collezione run_tests (dominio createRunTest, bridge, export, every-collection, backup/sync), schermata /progress/runtests (chunk lazy), il promemoria legge l'ultimo test dal registro; il vecchio settings.lastTest migra in un test "other" con id deterministico (legacyTestId) e la chiave si toglie solo dopo la scrittura. Prima visita 230,9/240 KB (+0,3 KB: bridge+factory in data-core). Backlog SNW-5100, SNW-5101.
