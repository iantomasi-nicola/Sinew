task: BIA reference (S400): raw scale measurements collection (SNW-902) + FFM/BF% estimate from impedance with several validated equations side by side, external reference, settings switch
owner: sub-agente Claude (worktree agent-a2f153b8569803110), su incarico esplicito della principale anche per la parte scientifica (registro SCI-BC)
branch: ai/beta/bia-reference (SOLO LOCALE, non pushato; integra la principale)
paths: packages/domain/src/scalemeasurement.ts, packages/domain/src/s400.ts, packages/science/src/body-composition*, packages/science/src/result.ts, packages/data/src/scale-records*, apps/web/src/features/scale, tools/e2e/tests/bia-reference.spec.ts, docs/SCIENTIFIC_METHODS.md (SCI-BC), packages/ui/src/components/Metric.module.css (una riga, fix di allineamento)
status: review
progress: 100%
updated: 2026-11-18
notes: fatto SNW-902 (scale_measurements + body_composition_settings, Zod, export, backup/sync), SCI-BC-03/04 con test a due vie, card spenta di default con intervallo, banda, «Come è calcolato», riferimento esterno; e2e verde a 390/820/1440. Da rileggere per la principale: fix di Metric in @sinew/ui e scelte scientifiche nel registro. Gate verdi il 18/11: lint, typecheck, test domain/science/data/ui/web, build + budget (JS 105,6 KB), e2e bia-reference + scale (18 passati); ramo di integrazione già incluso (nessuna novità).
