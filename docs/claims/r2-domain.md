task: R2 Dominio (Quantity, Money, ledger di magazzino, schemi Zod)
owner: AI principale (sessione Claude del 27/10 sera; il sub-agente originale non ha pushato nulla)
branch: claude/sinew-engine2-setup-0xhk4t
paths: packages/domain
status: in-progress
updated: 2026-10-27
notes: Quantity, conversioni dichiarate e Result integrati da Codex (ADR 0007, 28 test). Mancano: Money (centesimi, valuta, provenienza), ledger dei movimenti di magazzino con proiezioni pure, invarianti Σ pianificato = coperto + da comprare come property test, schemi Zod dei record di dominio. Unificare i tre tipi Result (domain, data, science): SNW-257.
