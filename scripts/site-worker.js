import quotes from "./worker.js";

const origins = new Set([
  "https://rayjfh.github.io",
  "https://stockpnl.rayjfh917.workers.dev",
]);

export default {
  async fetch(req, env) {
    if (!/^\/api\/?$/.test(new URL(req.url).pathname))
      return env.ASSETS.fetch(req);
    const origin = req.headers.get("Origin") || new URL(req.url).origin;
    if (!origins.has(origin)) return new Response(null, { status: 403 });
    if (req.method === "GET")
      return Response.json(
        { service: "stockpnl-quotes-v1" },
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
