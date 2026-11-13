task: SNW-1113 (+ SNW-1160..1169) CI più veloce: lavori paralleli (static / build+budget / e2e in 4 shard / audit), artefatto di build condiviso, deploy staging solo se tutto verde
owner: sub-agente Sonnet «ci-speed»
branch: ai/beta/ci-speed (SOLO LOCALE, non pushato)
paths: .github/workflows/ci.yml, .github/workflows/deploy-staging.yml, tools/e2e/playwright.config.ts, .gitignore (playwright-report/), docs/CI.md, docs/LEGACY_MAP.csv (SNW-1160..)
status: review
progress: 100%
updated: 2026-11-13
notes: nessuna logica di app. Non si possono provare su GitHub: tempi reali, workflow_call con artefatto, cache browser; vedi docs/CI.md.
