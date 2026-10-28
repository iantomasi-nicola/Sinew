task: V0.5 UI — Scan (codice a barre/QR dal vivo) vicino al campo barcode e Foto (etichetta, pack, marca, QR) vicino alla sezione label, compilazione alimento da foto con stime marcate; collegamento rete e chiavi AI sul dispositivo (SNW-295/296)
owner: sessione Claude «sinew-b5» (principale) — da assegnare a un sub-agente DOPO l'integrazione di v05-ui-foods (stessa area)
branch: claude/sinew-engine2-setup-0xhk4t
paths: apps/web/src/features/foods/capture (nuovo), apps/web/src/features/ai (nuovo: client AI iniettabile + chiavi del dispositivo), test in tools/e2e/tests/capture.spec.ts
status: claimed
updated: 2026-10-28
notes: spec e scelte di progetto in docs/V05_BRIEF.md (SNW-295/296). Il dominio e il parsing delle risposte AI sono già fatti dall'altra sessione (proposal.ts, ai-records.ts: parseAiFoodFill, proposeFoodFromLabel, foodAiContext, pickAiResult). Altra sessione: NON prenotare questa area; se serve un cambio in packages/domain|data, scrivilo in AGENT_HANDOFF «Richieste tra sessioni».
