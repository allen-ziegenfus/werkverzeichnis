import { defineConfig } from 'astro/config';
import react from "@astrojs/react";
import * as dotenv from 'dotenv';
dotenv.config()

// Ohne sie meldet sich in der Verwaltung niemand an (firebaseClient.js, #109).
const FIREBASE = ["PUBLIC_FIREBASE_PROJECT", "PUBLIC_FIREBASE_API_KEY", "PUBLIC_KUENSTLER"];
if (process.env.STRICT && FIREBASE.some(n => !process.env[n]))
  throw new Error(`Fehlt: ${FIREBASE.filter(n => !process.env[n]).join(", ")}`);
import sitemap from "@astrojs/sitemap";

// Dev-Server: /bilder/ liefert erst die veröffentlichte Seite (functions/bilder aus R2).
// Mit BILDER_VON (z. B. https://main.werkverzeichnis-c25.pages.dev) holt er sie dort,
// sonst fehlen lokal alle Vorschaubilder (#376). Nur `astro dev`, nicht im Build.
const BILDER_VON = process.env.BILDER_VON;

// https://astro.build/config
export default defineConfig({
  integrations: [react(), sitemap({ filter: (page) => !page.includes("/verwaltung/") && !page.includes("/suche/") })],
  site: process.env.SITE,
  // Wie bis Astro 6: Leerraum zwischen Elementen bleibt (Astro 7 entfernt ihn
  // sonst auch zwischen Inline-Elementen, etwa in Menü und Eigenschaften).
  compressHTML: true,
  vite: {
    // Im Build-Image (#129) ist node_modules ein Link; ohne das löst Vite Pfade
    // dorthin auf, und PostCSS verarbeitet Astro-Komponenten aus node_modules nicht.
    resolve: { preserveSymlinks: true },
    // Vite 8 leitet die Browser-Konsole an den Dev-Server weiter, wenn ein KI-Agent
    // ihn startet; dann ist console.* nicht mehr die des Browsers (Fehlersuche, #105).
    server: {
      forwardConsole: false,
      ...(BILDER_VON ? { proxy: { "/bilder/": { target: BILDER_VON, changeOrigin: true } } } : {}),
    },
  },
});