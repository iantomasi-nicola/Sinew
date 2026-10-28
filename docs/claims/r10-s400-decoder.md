task: R10 S400 decoder (pure): MiBeacon v5 frame, AES-128-CCM, object 0x6E16, draft measurement
owner: sessione Claude «01EdSFFM» (secondaria)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/domain/src/s400.ts, packages/domain/src/s400.test.ts
status: review
updated: 2026-10-28
notes: parte facile dell'integrazione con la bilancia (richiesta dell'utente): `parseS400Frame(bytes, {key, mac})` → peso, battito, impedenza 50 kHz o 250 kHz, GREZZI (nessuna formula di composizione corporea); `readingToMeasurementInput` → bozza per `createScaleMeasurement` (mai «standard» da sola). AES-128/CCM verificati su FIPS-197, RFC 3610 e frame costruite con l'AES-CCM di Node (chiave e MAC inventati). NON verificato su una bilancia vera: formato e regola del nonce dal parser `xiaomi-ble` e dallo spike di Engine (`scale-live.html`, sola lettura). La bind key passa solo come argomento: nessuna persistenza qui (segreti solo sul dispositivo, `packages/data` secrets). Fatto: `groupWeighings` unisce i frame (peso+50 kHz, 250 kHz) di una stessa pesata. Mancano: Web Bluetooth (UI, solo Pixel 9a/Chrome), flusso di inserimento chiave/MAC, equazione sperimentale (R-SCI).
