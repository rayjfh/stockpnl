import { defineConfig } from "@playwright/test";
export default defineConfig({
  testMatch: "**/*.spec.ts",
  timeout: 50000,
  webServer: {
    command:
      "BASE_PATH=/stockpnl/ node_modules/.bin/vite preview --host 127.0.0.1 --port 4173",
    url: "http://127.0.0.1:4173/stockpnl/",
  },
  use: {
    baseURL: "http://127.0.0.1:4173/stockpnl/",
    launchOptions: { executablePath: process.env.CHROMIUM },
  },
});
