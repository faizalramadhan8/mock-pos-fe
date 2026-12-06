/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import path from "path";

export default defineConfig({
  // POS di <cabang>.tbksanti.id/kasir (2 Des 2026, multi-cabang). Domain
  // utama dipakai landing page + toko online. Semua aset POS ikut berawalan
  // /kasir/, dan service worker-nya hanya menguasai /kasir/ — tidak lagi
  // menelan halaman lain di domain yang sama.
  base: "/kasir/",
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        name: "TBK Santi - Baking Ingredients Depot",
        short_name: "TBK Santi",
        description: "Baking ingredients depot point-of-sale system",
        theme_color: "#E11D48",
        background_color: "#FFF4F6",
        display: "standalone",
        scope: "/kasir/",
        start_url: "/kasir/",
        icons: [
          { src: "main_logo.jpeg", sizes: "any", type: "image/jpeg", purpose: "any" },
          { src: "main_logo.jpeg", sizes: "512x512", type: "image/jpeg", purpose: "maskable" },
        ],
      },
      workbox: {
        globPatterns: ["**/*.{js,css,html,svg,png,jpg,jpeg,woff2}"],
        // Penangan push ikut DI DALAM SW workbox. Satu scope hanya punya satu
        // service worker: dulu sw-push.js didaftarkan terpisah di /kasir/,
        // menggantikan SW workbox, lalu autoUpdate mendaftarkan sw.js lagi
        // dan penangan push hilang. Notifikasi stok tipis diam-diam berhenti.
        importScripts: ["sw-push.js"],
        // Exclude /shop/* dari SW navigation fallback (Bu Santi 20 Jul 2026).
        // SW POS aggressive claim scope "/" — kalau customer buka tbksanti.id
        // dulu (SW installed), lalu buka /shop, SW intercept navigation dan
        // return cached POS index.html. Denylist ini cegah SW handle route
        // ecom.
        navigateFallbackDenylist: [
          /^\/shop/,
          /^\/api/,
          /^\/storage/,
        ],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com/,
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts",
              expiration: { maxEntries: 10, maxAgeSeconds: 60 * 60 * 24 * 365 },
            },
          },
        ],
      },
    }),
  ],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  server: { port: 3000 },
  test: {
    globals: true,
    environment: "jsdom",
    setupFiles: ["./src/test/setup.ts"],
  },
});
