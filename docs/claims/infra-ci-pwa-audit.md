task: Infrastruttura CI: audit PWA/Lighthouse in CI e aggiornamento delle azioni (Node 20 -> 24)
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet Medium in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: .github/workflows/ci.yml, .github/workflows/deploy-staging.yml, tools/pwa-audit (nuovo)
status: review
updated: 2026-10-27
notes: nessuna azione di terzi (solo di iantomasi-nicola e GitHub); Lighthouse via npm con versione esatta >= 14 giorni; Chromium preinstallato (/opt/pw-browsers/chromium) in locale. Non tocca packages/* né apps/web.

note di chiusura: nuovo pacchetto tools/pwa-audit (script `pnpm --filter @sinew/pwa-audit lighthouse`): serve apps/web/dist con vite preview, controlla con il protocollo DevTools di Chrome che l'app sia installabile e il service worker attivo e che controlli la pagina ricaricata, poi lancia Lighthouse 13.5.0 (mobile) con soglie performance >= 0.85 e accessibilità >= 0.95. Lighthouse 13 non ha più la categoria PWA, per questo il controllo PWA è fatto via CDP. Passo aggiunto in ci.yml dopo `pnpm check` (usa il Chromium di Playwright come gli e2e). Azioni lasciate a @v4 (non verificabile la versione Node 24): SNW-263. Estensione ad altre rotte: SNW-262.
