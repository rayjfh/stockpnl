import { build, loadEnv, preview } from "vite";
import { localIndices, localStocks } from "./lan.js";
const url = loadEnv("lan", process.cwd(), "STOCKPNL_").STOCKPNL_LAN_QUOTES;
if (!url) throw Error("請在 .env.lan.local 設定 STOCKPNL_LAN_QUOTES");
const host = "127.0.0.1",
  port = 8910;
const origin = "http://" + host + ":" + port;
const options = {
  mode: "lan",
  base: "/",
  build: { outDir: "preview-root/lan" },
};
await build({
  ...options,
  define: { "import.meta.env.VITE_LOCAL_INDICES": JSON.stringify("1") },
});
const server = await preview({
  ...options,
  preview: { host, port, strictPort: true, cors: false },
  plugins: [
    {
      name: "local-market",
      configurePreviewServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (req.url !== "/local-indices" && req.url !== "/local-stocks")
            return next();
          if (
            req.method !== "POST" ||
            req.headers.host !== host + ":" + port ||
            req.headers.origin !== origin
          ) {
            res.writeHead(403).end();
            return;
          }
          try {
            const result =
              req.url === "/local-stocks"
                ? await localStocks(url)
                : await localIndices(url);
            res
              .writeHead(200, {
                "Content-Type": "application/json",
                "Cache-Control": "no-store",
              })
              .end(JSON.stringify(result));
          } catch {
            res.writeHead(503).end();
          }
        });
      },
    },
  ],
});
server.printUrls();
