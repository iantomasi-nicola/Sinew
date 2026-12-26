task: UX crude screens (rifare le schermate più grezze: Cibo, Spesa, Dispensa, Check-in, Oggi, Andamenti…)
owner: Claude sub-agente ux 26/12
branch: ai/ux/crude-screens (SOLO LOCALE, non pushato)
paths: docs/UX_CRUDE.md, apps/web/src/features/pantry, apps/web/src/features/shopping, apps/web/src/features/checkin, apps/web/src/features/today (esclusi Weight.tsx), apps/web/src/features/insights, apps/web/src/features/foods
status: review
progress: 95%
updated: 2026-12-26
notes: NON tocca today/Weight.tsx, DateField, mealplan, training, data/sync/science.
notes: fatto Oggi (Prossimo pasto in cima), Scade presto, Energia, righe alimento kcal, liste wide a riga singola; backlog SNW-7205..7209. Integrato claude/sinew-engine2-setup-0xhk4t (c309b29). today.spec e2e ancora con testi del vecchio riquadro (rotto dal day-diary).
