task: R8 data bridges for food prices and shopping extras (defect D2 of the V0.5 flow test)
owner: sessione Claude «01EdSFFM» (secondaria)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/data/src/price-records.ts, packages/data/src/price-records.test.ts, packages/domain/src/shopping.ts (createExtraItem), packages/data/src/domain-records.ts (helper esportati)
status: review
updated: 2026-10-28
notes: collezioni `food_prices` (prezzo corrente per alimento, provenienza e conferma conservate: una stima resta stima) e `shopping_extras` (extra non alimentari con prezzo atteso e ripetizione) in `ALL_DOMAIN_COLLECTION_SCHEMAS` (ora 14). Nuova factory `createExtraItem`. Chiude D2 (prezzi e extra non sopravvivevano al reload). API additive da approvare dalla principale. Lo storico prezzi non c'è: un record per alimento, il più recente vince.
