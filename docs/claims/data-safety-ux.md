task: SNW-2105 + SNW-2112 Spazio esaurito visibile (StorageFullError) e promemoria di backup
owner: sub-agente Sonnet «data-safety-ux»
branch: ai/beta/data-safety-ux (SOLO LOCALE, non pushato)
paths: apps/web/src/data (storage-alert, backup-reminder, runtime), apps/web/src/shell (avviso), apps/web/src/routes/SettingsData.tsx, apps/web/src/features/today (riga backup), apps/web/src/i18n/data-messages.ts, apps/web/src/features/foods/photo (liberare cache), tools/e2e (test nuovi)
status: review
progress: 95%
updated: 2026-12-24
notes: fatto SNW-2105 (avviso unico + putRecord restituisce storage-full invece di lanciare) e SNW-2112 (promemoria in Oggi e Impostazioni). Test unit ed e2e verdi; resta il merge e la verifica finale.
