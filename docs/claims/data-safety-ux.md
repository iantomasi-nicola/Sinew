task: SNW-2105 + SNW-2112 Spazio esaurito visibile (StorageFullError) e promemoria di backup
owner: sub-agente Sonnet «data-safety-ux»
branch: ai/beta/data-safety-ux (SOLO LOCALE, non pushato)
paths: apps/web/src/data (storage-alert, backup-reminder, runtime), apps/web/src/shell (avviso), apps/web/src/routes/SettingsData.tsx, apps/web/src/features/today (riga backup), apps/web/src/i18n/data-messages.ts, apps/web/src/features/foods/photo (liberare cache), tools/e2e (test nuovi)
status: in-progress
progress: 5%
updated: 2026-12-24
notes: avviso unico nello shell alimentato da un decoratore dello store; ultimo backup in localStorage (KeyValue) con schema Zod.
