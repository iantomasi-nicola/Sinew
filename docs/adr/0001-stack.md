# ADR 0001 — Stack

**Stato:** Accettata (27/10/2026)

## Contesto
Serve uno stack tipizzato, mantenibile da 1–2 AI in parallelo, con PWA offline-first e senza costi fissi. Il vecchio Engine (un file HTML da 17k righe, un solo `<script>`, UI a stringhe) ha prodotto errori sistematici (TDZ, wrapper a cascata, XSS dagli id, CSS con ~960 `!important`).

## Decisione
TypeScript strict · React 19 · Vite + `vite-plugin-pwa` (Workbox) · TanStack Router (fogli come rotte) · IndexedDB con Dexie · Zod sui confini · Zustand solo per stato effimero · CSS Modules + custom properties + `@layer` · grafici SVG propri su `d3-scale/shape` · Supabase (Postgres, Auth, RLS, Realtime, Storage, Edge Functions) · Cloudflare Pages · Vitest, fast-check, Playwright (+axe, visual), pgTAP, MSW · ESLint con `eslint-plugin-boundaries`, stylelint, size-limit, Lighthouse CI, commitlint. Monorepo pnpm: `apps/web`, `packages/{domain,data,ui,integrations,migrate-v0}`, `supabase/`, `e2e/`.

## Alternative scartate
Svelte/Solid (meno librerie accessibili e di drag&drop mature, meno prevedibili per più agenti); Next.js (SSR inutile); Tailwind (doppia lingua con un design system proprietario); Chart.js/Recharts (look generico, peso); Firebase (lock-in, NoSQL); PocketBase (serve hosting); Cloudflare D1 (manca l'auth); GitHub Pages (niente header HTTP).

## Conseguenze
Bundle da tenere sotto budget (JS iniziale ≤ 170 KB gzip). Le regole di dipendenza tra pacchetti sono verificate dal lint, non solo scritte.
