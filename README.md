# Sinew

App PWA per atleti ibridi: nutrizione, allenamento (corsa, calisthenics, forza) e composizione corporea in un unico motore di dati, offline-first.

**Stato (27/10/2026): V0 Foundation fatta, R5 (design system e shell) a metà.** Monorepo pnpm con app web installabile e offline, 3 palette, test nel browser e CI; staging su Cloudflare Pages. Nessuna funzione di dominio ancora visibile: l'app è un guscio per giudicare stile e installazione.

- **Per riprendere il lavoro: leggere `AGENTS.md` e `docs/START_HERE.md`.** Il ramo di lavoro attivo è `claude/sinew-engine2-setup-0xhk4t` (più avanti di `main`).
- Provare: `pnpm install && pnpm check`; `pnpm --filter @sinew/web dev` per sviluppare.
- Nome: **Sinew** (scelto il 27/10/2026; marchio non verificato legalmente, vedi `docs/BRAND.md`).
- Il vecchio progetto **Engine** (`iantomasi-nicola/engine`) resta invariato e online finché Sinew non è utilizzabile.

## Documentazione
| File | Contenuto |
|---|---|
| `AGENTS.md`, `docs/START_HERE.md` | Punto di ingresso e procedura per ogni AI (ricostruire lo stato, scegliere e prenotare il compito) |
| `CLAUDE.md` | Regole permanenti per ogni sessione/AI |
| `docs/MODEL_ROUTING.md` | Scelta del modello e delega ai sub-agenti |
| `docs/claims/` | Prenotazioni dei compiti tra AI (`scripts/claims.sh`) |
| `docs/PRODUCT_SPEC.md` | Visione, principi, definizione di V1.0, decisioni dell'utente |
| `docs/ROADMAP.md` | Versioni, milestone, dipendenze, rischi, stato |
| `docs/ARCHITECTURE.md` | Stack, moduli, dati, sync, sicurezza, metriche, test, migrazione |
| `docs/DESIGN_SYSTEM.md` | Identità, token, componenti, regole UX |
| `docs/BRAND.md` | Naming e concept di identità (Sinew) |
| `docs/SCIENTIFIC_METHODS.md` | Processo scientifico e registro delle formule |
| `docs/AGENT_HANDOFF.md` | Stato corrente, prossime azioni, workflow multi-AI |
| `docs/RELEASE_NOTES.md` | Cronologia delle pubblicazioni e modello di Release Report |
| `docs/SETUP.md` | Setup di GitHub, Supabase, Cloudflare e account di prova |
| `docs/LEGACY_AUDIT.md` | Audit del vecchio Engine e inventario Keep/Simplify/Later/Remove |
| `docs/LEGACY_MAP.csv` | Mappa di ogni requisito del vecchio backlog verso il nuovo |
| `docs/adr/` | Decisioni architetturali (ADR) |
