task: V0.5 UI — collegamento intervals.icu in sola lettura: impostazioni (ID atleta + chiave API solo sul dispositivo), sincronizzazione manuale e all'apertura, attività, allenamenti pianificati, wellness (peso, passi), cache locale, nessun doppio conteggio energetico, nessuna scrittura verso intervals.icu
owner: sessione Claude «01EdSFFM» (secondaria), sub-agente notturno in worktree /home/user/wt-icuui
branch: agent/icuui-night
paths: apps/web/src/features/icu/ (nuovo), una riga di rotta lazy in apps/web/src/routes.tsx, tools/e2e/tests/icu.spec.ts
status: review
updated: 2026-10-28
progress: 95%
notes: nessuna rete reale nei test (fetch finto, dati sintetici). Non tocca packages/ui, shell/destinations.ts, token, stili globali, i18n/messages.ts.

Fatto
- `apps/web/src/features/icu/`: `client.ts` (solo GET, chiave nell'header Authorization, errori leggibili, mai il testo del server), `credentials.ts` (secrets del dispositivo), `sync.ts` (lettura, porta Zod di `icuToRecords`, quarantena, scrittura atomica solo del nuovo, nessun doppio conteggio: `ownExternalIds` = sessioni locali), `state.ts` (stato per dispositivo in localStorage, letto con Zod, senza chiavi), `autosync.ts`, schermate `Icu`, `Connect`, `Activities`, `Planned`, `Wellness`, `Issues`, `SettingsLink` (Impostazioni), `routes.ts` (una riga `...icuRoutes` in `routes.tsx`), `messages.ts` it+en.
- Test: 39 unit/integrazione (fetch finto, dati sintetici, nessuna rete) e `tools/e2e/tests/icu.spec.ts` (3 scenari x 3 viewport: collega, leggi, ricarica, offline, chiave rifiutata, solo GET, axe, bersagli 44 px, niente scroll orizzontale).
- Toccati fuori dall'area, minimi: `routes.tsx` (1 riga), `routes/Settings.tsx` (sezione ripiegata), `main.tsx` (avvio lazy della lettura automatica), `public/_headers` (connect-src). Non toccati: packages/*, shell/destinations.ts, token, stili globali, i18n/messages.ts.
- Verificato: lint, typecheck, test apps/web (456), build + budget (JS 102,8/110 KB, CSS 3,6/10 KB), e2e completo 168 verdi (porta 4363), icu.spec 3 volte stabile.
