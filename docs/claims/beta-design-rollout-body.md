task: Rollout design premium su Oggi, Check-in, Progress, Energia, Allenamenti (Programma: Settimana/Registro/Massimali/Gara), Allenati (workout live), Impostazioni e Altro
owner: sub-agente «design-rollout-body» (Sonnet) per la principale
branch: ai/beta/design-rollout-body (SOLO LOCALE, non pushato)
paths: apps/web/src/features/{today,checkin,progress,training,workout,race}, apps/web/src/routes/{Settings*,More*}, apps/web/src/shell, packages/ui (solo estensioni di pattern con test), tools/e2e/tests
status: done
progress: 100% — lint, typecheck, test web 845 e ui 255, build+budget (JS 104,2 KB), e2e completo verde dopo il fix dei bersagli (359+91 passati)
updated: 2026-11-05
notes: non toccare mealplan, pantry, shopping, foods
