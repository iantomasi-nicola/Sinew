task: R4a Supabase server (tabelle records e record_history, push_records con lock per utente, pull_records, RLS, retention, test su Postgres reale)
owner: sessione Claude «sinew-b5» (AI che ha lanciato i sub-agenti del 27/10) — sub-agente Opus, integrato e riletto dall'orchestratore
branch: claude/sinew-engine2-setup-0xhk4t
paths: supabase, .github/workflows (solo il passo dei test SQL)
status: review
updated: 2026-10-27
notes: integrato nel ramo di integrazione. `bash supabase/tests/run.sh` verde su Postgres 16 reale (push, validazione, RLS con due utenti, pull, retention, concorrenza). La migrazione NON è applicata a nessun progetto Supabase (dev o prod): serve la conferma esplicita dell'utente e il token in CI. Resta: limite di dimensione di `data` per riga (SNW-256), orizzonte di resync (SNW-250), poi R4b (client di sync) che è libero.
