import { execSync } from "node:child_process";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";
import { startupChunks } from "./build/chunks";
import { securityHeaders } from "./build/headers";
import { SHORTCUTS } from "./src/pwa/shortcuts";
import pkg from "./package.json" with { type: "json" };

/** The commit being built: CI passes it, a local build asks git, and a build outside a repository says "dev". */
function commit(): string {
  const fromCi = process.env["GITHUB_SHA"];
  if (fromCi) return fromCi.slice(0, 7);
  try {
    return execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "dev";
  }
}

export default defineConfig({
  define: { __SINEW_BUILD__: JSON.stringify({ version: pkg.version, commit: commit(), builtAt: new Date().toISOString().slice(0, 10) }) },
  plugins: [
    react(),
    securityHeaders(),
    VitePWA({
      registerType: "prompt",
      manifest: {
        name: "Sinew",
        short_name: "Sinew",
        description: "Nutrition, training and body data for the hybrid athlete.",
        lang: "it",
        display: "standalone",
        start_url: "/",
        background_color: "#070c09",
        theme_color: "#070c09",
        icons: [
          { src: "icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
          { src: "icon-maskable-192.png", sizes: "192x192", type: "image/png", purpose: "maskable" },
          { src: "icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        shortcuts: SHORTCUTS.map((shortcut) => ({ ...shortcut, icons: [...shortcut.icons] })),
      },
      workbox: { importScripts: ["notification-click.js"], navigateFallback: "/index.html", globPatterns: ["**/*.{js,css,html,svg,png,woff2}"] },
    }),
  ],
  build: {
    target: "es2023",
    cssMinify: "lightningcss",
    rolldownOptions: {
      // The domain is pure by rule (the lint forbids clocks, network and storage there), so a module nothing uses can be dropped
      // and one used only by a lazy screen stays in that screen's chunk. Without this every domain module is kept in the first
      // download as soon as one screen uses it. The shared components are the same: without it the charts come with the first button.
      // What the first screen needs comes in three files (see build/chunks.ts): left to the default splitting it is about sixty tiny ones,
      // and on a slow network each round of requests costs more than their bytes.
      output: { codeSplitting: { groups: startupChunks(import.meta.dirname) } },
      treeshake: { moduleSideEffects: [{ test: /packages\/((domain|data)\/src\/|ui\/src\/.*\.tsx?$)/, sideEffects: false }] },
    },
  },
});
