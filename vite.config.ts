import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
export default defineConfig({
  base: process.env.BASE_PATH || "/",
  build: { rollupOptions: { input: ["index.html", "board.html"] } },
  plugins: [
    react(),
    tailwind(),
    VitePWA({
      registerType: "autoUpdate",
      manifest: {
        lang: "zh-TW",
        name: "StockPnL 股票損益",
        short_name: "StockPnL",
        theme_color: "#008a70",
        background_color: "#f6f8fa",
        display: "standalone",
        start_url: "./",
        scope: "./",
        icons: [
          ...[192, 512].map((n) => ({
            src: "stock-" + n + ".png",
            sizes: n + "x" + n,
            type: "image/png",
          })),
          {
            src: "stock-maskable.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        navigateFallbackDenylist: [/\/board\.html$/],
        maximumFileSizeToCacheInBytes: 10000000,
        globPatterns: [
          "indices.json",
          "market-overview.json",
          "market-session.json",
          "**/*.{js,css,html,png,webmanifest,gz}",
        ],
      },
    }),
    {
      name: "board-manifest",
      enforce: "post",
      transformIndexHtml: {
        order: "post",
        handler(html, ctx) {
          return ctx.path.endsWith("/board.html")
            ? html.replace("manifest.webmanifest", "board.webmanifest")
            : html;
        },
      },
    },
  ],
});
