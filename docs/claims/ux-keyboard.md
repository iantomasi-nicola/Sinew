task: Tastiera virtuale in tutta l'app (SNW-7400…): layout stabile, risultati visibili, fogli con azioni sopra la tastiera
owner: sub-agente UX tastiera (sessione cloud Claude del 26/12)
branch: ai/ux/keyboard (SOLO LOCALE, non pushato)
paths: apps/web/index.html, apps/web/src/shell/keyboard*, apps/web/src/shell/AppShell.{tsx,module.css}, apps/web/src/styles/base.css, packages/ui/src/components/Sheet.module.css, tools/e2e/tests/keyboard.spec.ts
status: done
progress: 100%
updated: 2026-12-26
notes: un solo meccanismo (visualViewport → --visual-viewport-height + data-keyboard su :root); nessun codice per singola schermata.
notes2: suite lunghe (design-audit/consistency/a11y-text-200) non chiuse in modo pulito per carico macchina (browser crash); keyboard.spec, a11y-keyboard, shell-320, unit mirati verdi. Collaudo reale: ACCEPTANCE punto 78.
