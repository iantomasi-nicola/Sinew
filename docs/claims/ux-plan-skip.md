task: UX Piano — «Salta» (Q1 a), «Ho mangiato altro» + «Come ieri» (D3), Dispensa con ricerca per prima (Q4 a)
owner: sub-agente Claude (ai/ux/plan-skip)
branch: ai/ux/plan-skip (SOLO LOCALE, non pushato)
paths: apps/web/src/features/mealplan, apps/web/src/features/pantry, apps/web/src/features/gestures, packages/ui (SwipeRow, swipe), packages/domain (mealplan, habits, checkin), packages/data (campo opzionale skipped), tools/e2e (usability-flows, keyboard)
status: done (branch locale, da integrare dalla principale)
progress: 100%
updated: 2026-12-27
notes: nessuna formula nuova; null ≠ 0; Q2/Q3 (intervals.icu) non toccate.

risultato: Salta (Q1 a), «Ho mangiato altro» con l'alimento di solito + «Come ieri» (D3), Dispensa con ricerca per prima e «Cosa avrò il…» ripiegata (Q4 a). Budget primo accesso 207,9 KB (limite 208): «Come ieri» su Oggi, setSkipped e usualNow caricano solo quando servono (others.ts, skip.ts, usual.ts). Voci di backlog SNW-8000…8011 in docs/LEGACY_MAP.csv.
