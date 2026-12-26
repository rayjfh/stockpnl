import { readClosingReports, withClosingBackup } from "./breadth.js";
import quotes, { json } from "./worker.js";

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

function readPage(pathname, timeout = 3500) {
  return json("https://rayjfh.github.io/stockpnl" + pathname, {
    timeout,
    cf: { cacheEverything: true, cacheTtl: 300 },
  });
}

async function breadthReport() {
  // Leave room for both TPEx formats and the backup within the client's 8s timeout.
  const latest = await readClosingReports((url) =>
    json(url, {
      timeout: 2500,
      cf: { cacheEverything: true, cacheTtl: 600 },
    }),
  );
  if (latest.breadth && latest.breadth.date === latest.otcBreadth?.date)
    return latest;
  try {
    return withClosingBackup(
      latest,
      await readPage("/market-overview.json", 2000),
    );
  } catch {
    return latest;
  }
}

async function publicReport(pathname) {
  try {
    const report = await readPage(pathname);
    return Response.json(report, {
      headers: { "Cache-Control": "public, max-age=60" },
    });
  } catch {
    return new Response(null, { status: 503 });
  }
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
        breadth ? await breadthReport() : { service: "stockpnl-quotes-v1" },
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
