// Personal Worker. No holdings, credentials or incoming headers are forwarded.
async function mis(symbols, retry = true) {
  const channels = symbols.flatMap((s) =>
    ["tse", "otc"].map((m) => m + "_" + s + ".tw"),
  );
  const url =
    "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=" +
    encodeURIComponent(channels.join("|")) +
    "&json=1&delay=0";
  const j = await json(url, { timeout: retry ? 4200 : 3500 });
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
  const wait = Number(j.userDelay);
  if (retry && wait >= 5000 && wait <= 6000) {
    const missing = symbols.filter(
      (s) =>
        !quotes.has(s) &&
        j.msgArray.some(
          (r) =>
            r.c === s &&
            r.z === "-" &&
            r.t >= "09:00:00" &&
            r.t < "13:30:00" &&
            Math.abs(taipei(r.d || "", r.t) - Date.now()) < 60000,
        ),
    );
    if (missing.length) {
      await new Promise((resolve) => setTimeout(resolve, wait));
      try {
        for (const q of await mis(missing, false)) quotes.set(q.s, q);
      } catch {
        /* Keep first batch. */
      }
    }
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
    if (body?.indices === true && Object.keys(body).length === 1)
      return Response.json(await indices(env), { headers });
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
const clean = (v) => Number(String(v).replaceAll(",", "").replace("%", ""));
function point(name, source, price, change, percent, at, delay) {
  if (
    !Number.isFinite(at) ||
    at > Date.now() + 60000 ||
    ![price, change, percent].every(Number.isFinite) ||
    price <= 0
  )
    return null;
  return { name, source, price, change, percent, at, delay };
}
function taipei(d, t) {
  return Date.parse(
    d.replace(/(....)(..)(..)/, "$1-$2-$3") + "T" + t + "+08:00",
  );
}
export async function json(url, { timeout, text = false, ...opts } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(
    () => controller.abort(),
    timeout ?? (opts.cf ? 4000 : 8500),
  );
  try {
    const r = await fetch(url, {
      ...opts,
      headers: {
        Accept: "application/json",
        "User-Agent": "StockPnL/1.0 (+https://rayjfh.github.io/stockpnl/)",
        ...opts.headers,
      },
      signal: controller.signal,
      redirect: "manual",
    });
    if (!r.ok) throw Error("HTTP" + r.status);
    return text ? await r.text() : await r.json();
  } finally {
    clearTimeout(timer);
  }
}
async function taiex(read) {
  const r = (
    await read(
      "https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_t00.tw&json=1&delay=0",
    )
  ).msgArray.find((r) => r.c === "t00");
  const price = clean(r.z),
    change = price - clean(r.y);
  return point(
    "發行量加權股價指數",
    "TWSE MIS",
    price,
    change,
    (change / clean(r.y)) * 100,
    taipei(r.d, r.t),
    "行情快照 · 延遲未定",
  );
}
async function tx(night, read) {
  const a = await read("https://mis.taifex.com.tw/futures/api/getQuoteList", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      MarketType: night ? "1" : "0",
      SymbolType: "F",
      KindID: "1",
      CID: "TXF",
      ExpireMonth: "",
      RowSize: "全部",
      PageNo: "",
      SortColumn: "",
      AscDesc: "A",
    }),
  });
  const r = a.RtData.QuoteList.find(
    (x) =>
      /^TXF[A-L]\d-[FM]$/.test(x.SymbolID) &&
      x.SymbolID.endsWith(night ? "-M" : "-F"),
  );
  if (!r || !/^\d{6}$/.test(r.CTime) || !r.CDiff || !r.CDiffRate) return null;
  const t = r.CTime.replace(/(..)(..)(..)/, "$1:$2:$3");
  if (
    night ? t > "05:00:00" && t < "15:00:00" : t < "08:45:00" || t > "13:45:00"
  )
    return null;
  // Night session CDate remains the evening start date after midnight.
  const at = taipei(r.CDate, t) + (night && t <= "05:00:00" ? 86400000 : 0);
  return point(
    "近月 " + (night ? "夜盤" : "日盤") + " · " + r.SymbolID,
    "TAIFEX MIS",
    clean(r.CLastPrice),
    clean(r.CDiff),
    clean(r.CDiffRate),
    at,
    "行情快照 · 延遲未定",
  );
}
export function eastern(value) {
  // Date-only Nasdaq responses identify a trading day, not a midnight trade.
  const dayOnly = /^[A-Za-z]{3} \d{1,2}, \d{4}$/.test(value);
  const wall = Date.parse(
    dayOnly ? value + " 16:00 GMT" : value.replace(/ ET$/, " GMT"),
  );
  if (!Number.isFinite(wall)) return NaN;
  const local = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hourCycle: "h23",
    hour: "2-digit",
  });
  const offset =
    (new Date(wall).getUTCHours() - Number(local.format(wall)) + 24) % 24;
  return wall + offset * 3600000;
}
async function sox(env, read) {
  if (env.SOX_URL?.startsWith("https://")) {
    try {
      const q = await read(
        env.SOX_URL,
        env.SOX_TOKEN
          ? {
              headers: { Authorization: "Bearer " + env.SOX_TOKEN },
              timeout: 3000,
            }
          : { timeout: 3000 },
      );
      const v = point(
        "PHLX Semiconductor",
        "SOX 授權來源",
        q.price,
        q.change,
        q.percent,
        Date.parse(q.at),
        q.realtime === true ? "即時來源" : "延遲未定",
      );
      if (v) return v;
    } catch {
      /* try Nasdaq */
    }
  }
  let r;
  try {
    r = (
      await read("https://api.nasdaq.com/api/quote/SOX/info?assetclass=index", {
        timeout: 5000,
      })
    ).data.primaryData;
    if (!r?.lastTradeTimestamp || !(clean(r.lastSalePrice) > 0)) throw Error();
  } catch {
    const c = (
      await read(
        "https://api.nasdaq.com/api/quote/SOX/chart?assetclass=index",
        { timeout: 3000 },
      )
    ).data;
    if (c?.symbol !== "SOX") throw Error();
    r = { ...c, lastTradeTimestamp: c.timeAsOf };
  }
  return point(
    "PHLX Semiconductor",
    "Nasdaq",
    clean(r.lastSalePrice),
    clean(r.netChange),
    clean(r.percentageChange),
    eastern(r.lastTradeTimestamp),
    !r.lastTradeTimestamp.includes(":")
      ? "盤後日資料 · 僅提供日期"
      : r.isRealTime === true
        ? "即時來源"
        : "延遲報價 · 分鐘數未提供",
  );
}
// Daily files supply a dated close only. Never assign the download time to a trade.
async function txClose(read) {
  const rows = await read(
    "https://openapi.taifex.com.tw/v1/DailyMarketReportFut",
    { timeout: 3500, cf: { cacheTtl: 900 } },
  );
  const month = "ContractMonth(Week)";
  const row = rows
    .filter(
      (r) =>
        r.Contract === "TX" &&
        r.TradingSession === "一般" &&
        /^\d{8}$/.test(r.Date) &&
        /^\d{6}$/.test(r[month]) &&
        clean(r.Last) > 0,
    )
    .sort(
      (a, b) =>
        Number(b.Date) - Number(a.Date) || Number(a[month]) - Number(b[month]),
    )[0];
  if (
    !row ||
    !String(row.Change ?? "").trim() ||
    !String(row["%"] ?? "").trim()
  )
    return null;
  return point(
    "近月 日盤 · " + row[month],
    "TAIFEX OpenAPI",
    clean(row.Last),
    clean(row.Change),
    clean(row["%"]),
    taipei(row.Date, "13:45:00"),
    "備援盤後日資料 · 僅提供日期",
  );
}
async function soxClose(read) {
  const csv = await read(
    "https://fred.stlouisfed.org/graph/fredgraph.csv?id=NASDAQSOX",
    {
      timeout: 3500,
      text: true,
      headers: { Accept: "text/csv" },
      cf: { cacheTtl: 900 },
    },
  );
  const [prev, last] = csv
    .trim()
    .split(/\r?\n/)
    .map((line) => line.split(","))
    .filter(
      ([day, value]) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number(value) > 0,
    )
    .slice(-2);
  if (!last || last[0] <= prev[0]) return null;
  const price = Number(last[1]),
    change = price - Number(prev[1]);
  return point(
    "PHLX Semiconductor",
    "Nasdaq / FRED",
    price,
    change,
    (change / Number(prev[1])) * 100,
    eastern(last[0] + " 16:00 ET"),
    "備援盤後日資料 · 僅提供日期",
  );
}
export async function indices(env, read = json, preferredTX) {
  const status = [];
  const backupRequest = env.BACKUP_URL
    ? json(env.BACKUP_URL, { cf: { cacheTtl: 60 } }).catch(() => null)
    : null;
  const [TAIEX, day, night, SOX] = await Promise.all(
    [
      taiex(read),
      preferredTX ? Promise.resolve(preferredTX) : tx(false, read),
      preferredTX ? Promise.resolve(null) : tx(true, read),
      sox(env, read),
    ].map((p, i) =>
      p
        .then((q) => {
          status[i] = q ? "ok" : "empty";
          return q;
        })
        .catch((e) => {
          status[i] = /^HTTP[0-9]{3}$/.test(e.message) ? e.message : e.name;
          return null;
        }),
    ),
  );
  const result = {
    status,
    TAIEX,
    TX: (night?.at || 0) > (day?.at || 0) ? night : day,
    SOX,
  };
  const [backup, dailyTx, dailySox] = await Promise.all([
    backupRequest,
    !day ? txClose(read).catch(() => null) : null,
    !SOX ? soxClose(read).catch(() => null) : null,
  ]);
  for (const [id, close] of [
    ["TX", dailyTx],
    ["SOX", dailySox],
  ]) {
    if (close && close.at > (result[id]?.at ?? 0)) result[id] = close;
  }
  if (backup) {
    for (const id of ["TAIEX", "TX", "SOX"]) {
      const q = backup[id];
      if (
        !q ||
        typeof q.name !== "string" ||
        typeof q.source !== "string" ||
        q.at <= (result[id]?.at || 0)
      )
        continue;
      const v = point(
        q.name,
        q.source,
        q.price,
        q.change,
        q.percent,
        q.at,
        String(q.delay || "").includes("僅提供日期")
          ? "備援盤後日資料 · 僅提供日期"
          : "備援快照 · 非即時",
      );
      if (v) result[id] = v;
    }
  }
  return result;
}
