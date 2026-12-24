// @ts-check
import { defineConfig } from 'astro/config';
import { offlineList } from './scripts/offline-list.mjs';

// Base-aware paths (BRIEF §C): the site deploys to a GitHub Pages subpath now
// (https://auhin-hub.github.io/blitz-technical-house/) and can move to a custom
// domain later with no rewrite. Always build URLs from import.meta.env.BASE_URL
// (see src/lib/config.ts) — never hard-code the leading "/blitz-technical-house".
export default defineConfig({
  site: 'https://auhin-hub.github.io',
  base: '/blitz-technical-house',
  trailingSlash: 'ignore',
  // Static output — the front-end is static (GitHub Pages); it talks to Supabase
  // at runtime from light client islands. (Astro's default is already 'static'.)
  output: 'static',
  integrations: [offlineList],
  // Keep the space between inline elements ("</strong> <em>"); Astro 7's own default
  // drops it when it falls on a line break.
  compressHTML: true,
  // The phones we care about: a mid-range Android and an iPhone a few years old.
  vite: { build: { cssTarget: ['chrome111', 'edge111', 'firefox114', 'safari16.4', 'ios16.4'] } },
  build: {
    // Emit /page/index.html so the base-aware routes resolve cleanly on Pages.
    format: 'directory',
  },
});
