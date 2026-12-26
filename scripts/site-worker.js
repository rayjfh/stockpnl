import { readClosingReports } from "./breadth.js";
import quotes from "./worker.js";

const origins = new Set([
  "https://rayjfh.github.io",
  "https://stockpnl.rayjfh917.workers.dev",
]);

// Pages builds these public reports on a schedule. A Worker build can omit them.
const reports = new Set([
  "/market-overview.json",
  "/market-session.json",
  "/indices.json",
]);

async function publicReport(pathname) {
  try {
    const response = await fetch(
      "https://rayjfh.github.io/stockpnl" + pathname,
      {
        redirect: "error",
        signal: AbortSignal.timeout(3500),
        cf: { cacheEverything: true, cacheTtl: 300 },
      },
    );
    if (
      response.ok &&
      response.headers.get("Content-Type")?.startsWith("application/json")
    )
      return new Response(response.body, {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "public, max-age=60",
        },
      });
  } catch {
    // The client retains its last valid local data.
  }
  return new Response(null, { status: 503 });
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    if (req.method === "GET" && reports.has(pathname))
      return publicReport(pathname);
    const breadth = pathname === "/api/breadth";
    if (!breadth && !/^\/api\/?$/.test(pathname)) return env.ASSETS.fetch(req);
    const origin = req.headers.get("Origin") || new URL(req.url).origin;
    if (!origins.has(origin)) return new Response(null, { status: 403 });
    if (breadth && req.method !== "GET")
      return new Response(null, { status: 405 });
    if (req.method === "GET")
      return Response.json(
        breadth
          ? await readClosingReports()
          : { service: "stockpnl-quotes-v1" },
        {
          headers: {
            "Access-Control-Allow-Origin": origin,
            Vary: "Origin",
            "Cache-Control": "no-store",
          },
        },
      );
    return quotes.fetch(req, {
      ORIGIN: origin,
      USE_MIS: "1",
      BACKUP_URL: "https://rayjfh.github.io/stockpnl/market-session.json",
      SOX_URL: env.SOX_URL,
      SOX_TOKEN: env.SOX_TOKEN,
    });
  },
};
