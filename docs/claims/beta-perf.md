task: SNW-1161 (+ SNW-1180..1189) Lighthouse performance sotto soglia: riprodurre, distinguere varianza da regressione, ridurre il JS all'avvio, audit robusto (n esecuzioni e mediana)
owner: sub-agente Sonnet «perf»
branch: ai/beta/perf (SOLO LOCALE, non pushato)
paths: tools/pwa-audit, apps/web/src/main.tsx, apps/web/src/i18n, apps/web/src/routes.tsx (solo lazy), apps/web/vite.config.ts, docs/CI.md, docs/LEGACY_MAP.csv (SNW-1180..)
status: review
progress: 95%
updated: 2026-11-17
notes: JS avvio -42 KB gzip (data tree-shake + chunk condiviso), shell subito (FCP simulato 2,7 -> 2,2 s), audit a mediana di 5. Locale: mediana 0,82 (baseline 979ff2e 0,78); LCP ~4,0 s resta il limite (SNW-1181..1183). Da verificare in CI.
