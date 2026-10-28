task: V0.5 esportazione a tabelle/CSV (SNW-088), parte pura: exportTables + toCsv, senza librerie né rete
owner: sessione Claude «01EdSFFM» (secondaria), notte
branch: agent/csv-night (SOLO LOCALE, non pushato)
paths: packages/data/src/export-tables.ts, packages/data/src/export-tables.test.ts, packages/data/src/index.ts (solo aggiunte in coda), docs/claims/v05-export-tables.md
status: review
progress: 100%
updated: 2026-10-28
notes: Fatto (puro, senza librerie né rete). exportTables(records, {header, includeIds?}) -> {tables, skipped}: 20 tabelle da 16 collezioni (recipe_ingredients, workout_sets, week_template_entries come tabelle figlie); intestazioni dal chiamante; celle null/testo/numero (numero = testo decimale canonico, soldi da centesimi con aritmetica intera); date ISO; ID interni solo con includeIds; tombstone esclusi; record illeggibili in skipped con motivo su una riga. toCsv(table, {delimiter, decimal, bom?}): RFC 4180 (CRLF); regola anti-formula: cella TESTO che inizia con = + - @ TAB CR prefissata con apostrofo, cella NUMERO canonica mai toccata (negativi veri intatti), numero non canonico trattato come testo. DECISIONI/NOTE: (1) personal_records non ha collezione in ALL_DOMAIN_COLLECTION_SCHEMAS: nessuna tabella (un test fallisce se una collezione nuova non ha tabella). (2) numeri >= 1e21 non rappresentabili: cella vuota (il dominio li rifiuta comunque). (3) booleani come testo true/false, enum come codici stabili. (4) API nuova in coda a index.ts da approvare dalla principale. Verifica: pnpm lint, pnpm -r typecheck, @sinew/data test (654 test) verdi.
