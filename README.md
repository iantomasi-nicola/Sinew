# Sinew

App PWA per atleti ibridi: nutrizione, allenamento (corsa, calisthenics, forza) e composizione corporea in un unico motore di dati, offline-first.

**Stato: pre-V0 — R0 locale e spike R1 in corso.** Workspace pnpm, confini del dominio verificati dal lint e modelli di test per cursore e trasporto sync. L'applicazione non è ancora implementata; nessuna milestone è completata.

- Nome: **Sinew** (scelto il 27/10/2026; marchio non verificato legalmente, vedi `docs/BRAND.md`).
- Il vecchio progetto **Engine** (`iantomasi-nicola/engine`) resta invariato e online finché Sinew non è utilizzabile.
- Per cominciare a lavorare leggere `CLAUDE.md` e `docs/AGENT_HANDOFF.md`.

## Verifiche locali

Con Node della `.node-version` e pnpm della `package.json`, dalla radice:

```sh
pnpm install --frozen-lockfile
pnpm check
```

Nel cloud preparato, prima eseguire `source /workspace/sinew-tools/activate.sh`.
Il comando esegue lint, controllo TypeScript della radice e dei pacchetti, e test.
Le regole architetturali sono in `eslint.config.mjs` e verificate con import
positivi/negativi. TypeScript 6.0.3 è allineato al supporto del parser ESLint.
I test sync dimostrano un limite del cursore e verificano il trasporto sintetico;
non certificano un motore reale. Vedi `spikes/sync/README.md` e `docs/TECHNICAL_REVIEW.md`.

## Documentazione
| File | Contenuto |
|---|---|
| `CLAUDE.md` | Regole permanenti per ogni sessione/AI |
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
