task: Beta — Nutri-Score (badge A–E) e foto prodotto in interfaccia + client Storage (SNW-540/542 lato client, SNW-496)
owner: sub-agente Sonnet (sessione sinew-b5)
branch: ai/beta/nutriscore-photo (SOLO LOCALE, non pushato)
paths: apps/web/src/features/foods (badge, foto, photo/), apps/web/src/sync (storage.ts, auth, service), packages/ui (NutriScoreBadge), packages/tokens (--color-nutri-*), tools/e2e/tests/food-photo.spec.ts + support/fake-supabase.ts
status: review
progress: 100%
updated: 2026-11-04
notes: nessuna modifica a packages/domain|data|sync. Foto: servizio con coda ritentabile in IndexedDB «sinew-photos», URL firmati 120 s, rimozione dopo 1 ora (Annulla). Backlog SNW-550..555. Resta da verificare su Supabase dev reale (SNW-542).
