task: V0.5 UI — collegamento intervals.icu in sola lettura: impostazioni (ID atleta + chiave API solo sul dispositivo), sincronizzazione manuale e all'apertura, attività, allenamenti pianificati, wellness (peso, passi), cache locale, nessun doppio conteggio energetico, nessuna scrittura verso intervals.icu
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente notturno in worktree /home/user/wt-icuui
branch: agent/icuui-night
paths: apps/web/src/features/icu/ (nuovo), una riga di rotta lazy in apps/web/src/routes.tsx, tools/e2e/tests/icu.spec.ts
status: active
updated: 2026-10-28
progress: 25%
notes: nessuna rete reale nei test (fetch finto, dati sintetici). Non tocca packages/ui, shell/destinations.ts, token, stili globali, i18n/messages.ts.
