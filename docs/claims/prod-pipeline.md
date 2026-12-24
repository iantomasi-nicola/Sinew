task: SNW-2109 workflow deploy-production.yml + script check-prod-bundle; SNW-169 funzione Edge «recipe-import» (ricetta da link lato server, anti-SSRF)
owner: sub-agente Sonnet «prod-pipeline»
branch: ai/beta/prod-pipeline (SOLO LOCALE, non pushato)
paths: .github/workflows/deploy-production.yml, apps/web/scripts/check-prod-bundle.mjs, supabase/functions/, supabase/migrations (nuova migrazione quota), supabase/tests, apps/web/src/features/foods/recipeimport/, apps/web/src/sync/ (solo l'accesso alle funzioni), tools/e2e/tests/support/fake-supabase.ts, tools/e2e/tests/recipes-import.spec.ts, docs/SECURITY.md, docs/PRODUCTION.md, docs/CI.md, pnpm-workspace.yaml
status: review
progress: 100%
updated: 2026-12-24 (rimane da provare su Supabase/Cloudflare veri: vedi PRODUCTION.md §3b, §4b)
notes: nessun deploy reale, nessun progetto Supabase/Cloudflare contattato.
