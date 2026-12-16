// Personal Worker. No holdings, credentials or incoming headers are forwarded.
async function mis(symbols) {
  const channels = symbols.flatMap((s) =>
    ["tse", "otc"].map((m) => m + "_" + s + ".tw"),
  );
  const url =
    "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=" +
    encodeURIComponent(channels.join("|")) +
    "&json=1&delay=0";
  const res = await fetch(url, {
    signal: AbortSignal.timeout(7000),
    redirect: "error",
  });
  if (!res.ok) return [];
  const j = await res.json();
  if (j.rtcode !== "0000" || !Array.isArray(j.msgArray)) return [];
  const quotes = new Map();
  const positive = (v) => /^\d+(\.\d+)?$/.test(v) && Number(v) > 0;
  for (const r of j.msgArray) {
    if (
      !symbols.includes(r.c) ||
      !positive(r.z) ||
      !/^\d{8}$/.test(r.d) ||
      !/^\d\d:\d\d:\d\d$/.test(r.t)
    )
      continue;
    const time = Date.parse(
      r.d.replace(/(....)(..)(..)/, "$1-$2-$3") + "T" + r.t + "+08:00",
    );
    if (
      !Number.isFinite(time) ||
      time > Date.now() + 60000 ||
      r.t < "09:00:00" ||
      r.t > "13:30:00"
    )
      continue;
    const q = {
      s: r.c,
      price: String(r.z),
      at: new Date(time).toISOString(),
      source: "TWSE MIS",
      delay: "MIS 快照 · 延遲未定",
      state: r.t === "13:30:00" ? "收盤" : "最近成交",
    };
    for (const [k, v] of Object.entries({
      prev: r.y,
      open: r.o,
      high: r.h,
      low: r.l,
    }))
      if (positive(v)) q[k] = String(v);
    quotes.set(r.c, q);
  }
  return [...quotes.values()];
}
export default {
  async fetch(req, env) {
    const headers = {
      "Access-Control-Allow-Origin": env.ORIGIN,
      "Content-Type": "application/json",
      Vary: "Origin",
    };
    if (req.method !== "POST" || req.headers.get("Origin") !== env.ORIGIN)
      return new Response(null, { status: 403 });
    const body = await req.json().catch(() => null);
    const symbols = body?.symbols;
    if (
      !Array.isArray(symbols) ||
      !symbols.length ||
      Object.keys(body).length !== 1 ||
      symbols.length > 100 ||
      symbols.some(
        (s) => typeof s !== "string" || !/^(\d{4,6}[A-Z]{0,2})$/.test(s),
      )
    )
      return new Response(null, { status: 400, headers });
    const result = [];
    const taiwan = [...new Set(symbols.filter((s) => /^\d/.test(s)))];
    if (taiwan.length > 15) return new Response(null, { status: 429, headers });
    if (env.FUGLE_KEY && env.USE_MIS !== "1")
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
    if (!env.FUGLE_KEY || env.USE_MIS === "1") {
      const missing = taiwan.filter((s) => !result.some((q) => q.s === s));
      if (missing.length)
        try {
          result.push(...(await mis(missing)));
        } catch {
          /* Keep the daily fallback available. */
        }
    }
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
