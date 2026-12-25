task: Guscio a 320 px con testo al 200 % (SNW-5200, SNW-5307): barra alta una riga, barra bassa senza sovrapposizioni, segmentati che vanno a capo
owner: sub-agente Sonnet «shell-320»
branch: ai/beta/shell-320 (SOLO LOCALE, non pushato)
paths: apps/web/src/shell/**, packages/ui/src/components/SegmentedControl*, apps/web/src/pwa/UpdateButton*, tools/e2e/tests/shell-320.spec.ts, docs/ACCESSIBILITY.md, docs/LEGACY_MAP.csv (SNW-5900+)
status: review
progress: 95%
updated: 2026-12-25
notes: non tocca features/training, insights, nutrition, progress.
notes: fatto; misura in tools/e2e/tests/shell-320.spec.ts. Residuo su HEAD non mio: SNW-5902 (QuantityField test).
