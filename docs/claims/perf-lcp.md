task: SNW-1161 (+ SNW-1181, SNW-1183) Lighthouse performance: ridurre LCP e avvio
owner: sub-agente Sonnet «perf-lcp»
branch: ai/beta/perf-lcp (SOLO LOCALE, non pushato)
paths: apps/web (index.html, main.tsx, styles, features/today, scripts/budget.mjs), docs/PERFORMANCE.md, docs/LEGACY_MAP.csv
status: review
progress: 90%
updated: 2026-12-24
notes: prima 0,82 (FCP 2864, LCP 3920, TBT 95, CLS 0,052); dopo 0,81-0,84 (FCP 760-1190, LCP ~3900-4100, TBT 200-260, CLS ~0,005). Obiettivo 0,87 NON raggiunto/verificato: macchina con load 10-50 per altri agenti. Dettagli in docs/PERFORMANCE.md; backlog SNW-1500/1501.
