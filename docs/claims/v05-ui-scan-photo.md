task: V0.5 UI — Scan (codice a barre/QR dal vivo) vicino al campo barcode e Foto (etichetta, pack, marca, QR) vicino alla sezione label, compilazione alimento da foto con stime marcate; collegamento rete e chiavi AI sul dispositivo (SNW-295/296)
owner: sub-agente Claude (Sonnet) lanciato dalla sessione «sinew-b5» (principale)
branch: claude/sinew-engine2-setup-0xhk4t
paths: apps/web/src/features/foods/capture (nuovo), apps/web/src/features/ai (nuovo: client AI iniettabile + chiavi del dispositivo), test in tools/e2e/tests/capture.spec.ts
status: review
progress: 100%
updated: 2026-10-28
notes: spec e scelte di progetto in docs/V05_BRIEF.md (SNW-295/296). Il dominio e il parsing delle risposte AI sono già fatti dall'altra sessione (proposal.ts, ai-records.ts: parseAiFoodFill, proposeFoodFromLabel, foodAiContext, pickAiResult). Altra sessione: NON prenotare questa area; se serve un cambio in packages/domain|data, scrivilo in AGENT_HANDOFF «Richieste tra sessioni».

## Cosa c'è (sub-agente, 28/10)
- `apps/web/src/features/ai/`: porta `AiClient` (+ `createFetchAiClient` per Gemini: chiave in header, ripiego tra modelli con `pickAiResult`/`shouldTryNext`, timeout, annulla), `askAi`, sezione «Chiavi AI» in Impostazioni (`#ai-keys`), chiavi solo in `store.secrets()`.
- `apps/web/src/features/foods/capture/`: decodifica locale (`BarcodeDetector` o `@zxing/library` 0.21.3 caricata a richiesta, `decode.ts`/`zxing-decode.ts`), rotte `/foods/scan`, `/foods/photo`, `/foods/photo/review`, coda offline delle foto (IndexedDB `sinew-capture`, solo finché non partono), `useCapture` nell'editor. Collegamento minimo: `FoodEditor`/`FoodEditPage`/`FoodsRouter`/`use-draft.ts` (opzione `adopt`), `Settings.tsx`, `_headers` (connect-src Gemini), `vite.config.ts` (domain senza effetti collaterali: JS iniziale 107,6 KB).
- Test: 78+ unit (ai, decode, scan, photo, review, units) e `tools/e2e/tests/capture.spec.ts` (18 = 6 scenari × 3 viewport, camera finta con file mjpeg).
- Backlog: SNW-340..347 in `docs/LEGACY_MAP.csv`.
