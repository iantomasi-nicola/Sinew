task: B1 Collegare dati locali e sync all'app: account (accesso e-mail/password, registrazioni chiuse), primo collegamento (unisci / usa cloud / usa locale), indicatore «dati al sicuro», backup ed esportazione/ripristino da Impostazioni
owner: sessione Claude «sinew-b5» (principale) — sub-agente Sonnet High in worktree, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: apps/web/src/sync (nuovo), apps/web/src/routes/Account.tsx (nuovo), apps/web/src/routes.tsx, apps/web/src/routes/Settings.tsx, apps/web/src/shell, apps/web/src/i18n/messages.ts (solo chiavi nuove), apps/web/package.json, apps/web/.env.example, tools/e2e/tests
status: claimed
updated: 2026-10-27
notes: usa in SOLA LETTURA packages/sync, packages/data (API pubblica) e packages/ui. Supabase dev: ref ydxbeqnlxmpihryknpov, migrazione già applicata. Nessun segreto in git (la chiave publishable è pubblica per progetto).
