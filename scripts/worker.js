// Optional personal deployment. Set ORIGIN, TW_URL and FUGLE_KEY (secret).
export default {
  async fetch(req, env) {
    const headers = {
      "Access-Control-Allow-Origin": env.ORIGIN,
      "Content-Type": "application/json",
      Vary: "Origin",
    };
    if (req.method !== "POST" || req.headers.get("Origin") !== env.ORIGIN)
      return new Response(null, { status: 403 });
    const { symbols } = await req.json();
    if (
      !Array.isArray(symbols) ||
      symbols.length > 100 ||
      symbols.some(
        (s) => typeof s !== "string" || !/^(\d{4,6}[A-Z]{0,2})$/.test(s),
      )
    )
      return new Response(null, { status: 400, headers });
    const result = [];
    const taiwan = [...new Set(symbols.filter((s) => /^\d/.test(s)))];
    if (taiwan.length > 15) return new Response(null, { status: 429, headers });
    if (env.FUGLE_KEY)
      await Promise.all(
        taiwan.map(async (s) => {
          try {
            const r = await fetch(
              "https://api.fugle.tw/marketdata/v1.0/stock/intraday/quote/" + s,
              {
                headers: { "X-API-KEY": env.FUGLE_KEY },
                signal: AbortSignal.timeout(7000),
              },
            );
            if (!r.ok) return;
            const q = await r.json(),
              trade = q.lastTrade;
            if (
              q.symbol !== s ||
              !trade ||
              !(trade.price > 0) ||
              !(trade.time > 0) ||
              q.isTrial ||
              trade.isTrial
            )
              return;
            const ms = Math.floor(trade.time / 1000);
            if (ms < 1e12 || ms > Date.now() + 60000) return;
            const row = {
              s,
              price: String(trade.price),
              at: new Date(ms).toISOString(),
              source: "富果 Fugle",
              delay: "成交報價 · 延遲依方案",
              state: q.isClose ? "收盤" : "最近成交",
            };
            for (const [k, v] of Object.entries({
              prev: q.previousClose,
              open: q.openPrice,
              high: q.highPrice,
              low: q.lowPrice,
            }))
              if (v > 0) row[k] = String(v);
            result.push(row);
          } catch {
            /* Preserve prior quotes on individual upstream failure. */
          }
        }),
      );
    if (env.TW_URL && result.length < taiwan.length) {
      try {
        const daily = await (
          await fetch(env.TW_URL, { signal: AbortSignal.timeout(4500) })
        ).json();
        for (const q of daily)
          if (taiwan.includes(q.s) && !result.some((x) => x.s === q.s))
            result.push(q);
      } catch {
        /* Never discard valid trades on daily fallback failure. */
      }
    }
    return Response.json(result, { headers });
  },
};
