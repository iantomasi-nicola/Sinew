task: Beta S400 scale screen (Web Bluetooth, bind key on device, preview and one-tap save as a measured weigh-in)
owner: sub-agente Claude (worktree agent-a908914863dc1606a)
branch: ai/beta/s400-scale (SOLO LOCALE, non pushato; integra la principale)
paths: apps/web/src/features/scale, voce in Impostazioni (Settings.tsx), rotte in routes.tsx, test e2e scale
status: in-progress
progress: 5%
updated: 2026-11-10
notes: usa il decoder S400 gia pronto (packages/domain/src/s400.ts); BLE iniettabile con finto sintetico; bind key e MAC solo nei segreti del dispositivo.
