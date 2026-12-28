// Optional VPN-only Compose sidecar. Never forward credentials or URL parameters.
import { createServer } from "node:https";
import { readFileSync } from "node:fs";
const origins = new Set([
  "https://rayjfh.github.io",
  "https://stockpnl.rayjfh917.workers.dev",
]);
createServer(
  { cert: readFileSync("/tls/cert.pem"), key: readFileSync("/tls/key.pem") },
  async (req, res) => {
    const origin = req.headers.origin;
    if (!origins.has(origin) || req.url !== "/api/quotes")
      return res.writeHead(403).end();
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "OPTIONS")
      return res
        .writeHead(204, {
          "Access-Control-Allow-Methods": "GET",
          "Access-Control-Allow-Private-Network": "true",
        })
        .end();
    if (req.method !== "GET") return res.writeHead(405).end();
    try {
      const upstream = await fetch("http://quotes:8900/api/quotes", {
        redirect: "error",
        signal: AbortSignal.timeout(7200),
      });
      if (!upstream.ok) throw Error();
      const data = await upstream.json();
      res
        .writeHead(200, {
          "Content-Type": "application/json",
          "X-Content-Type-Options": "nosniff",
        })
        .end(JSON.stringify(data));
    } catch {
      res.writeHead(502).end();
    }
  },
).listen(8443);
